# T-52 — независимое ревью резерва, вызовов и доплат

Shynbulat Kazbek (Kazbekio, 24B032123), Architecture & Security · 2 декабря 2026.
Реализация [PR #47](https://github.com/Theleriz/Hospital-Ward-Management/pull/47/files)
на коммите [`bdcf502634948ba254a87ac2142b2f4d9818387d`][implementation],
слита в [`4e5a5ee9b72062a11cc9cc083f8be7598aa494a2`][main].
Все ссылки на исходники в findings закреплены на этих SHA. Для первой установки
использован предыдущий [`a8e28ea53c03ec9559c12d8e2476dc8a64f3e85b`][previous].

## Состояние реализации

| Слой | Состояние на проверенном SHA |
|---|---|
| PostgreSQL | Четыре таблицы, два представления, ранжирование резерва, четыре процедуры и триггер журнала. Чистая установка добавляет демонстрационные записи. Отдельная миграция устанавливает схему и четыре правила. Вызов сразу меняет `OffShift` на `Available`, может добавить назначение через `sp_AssignWardNurse`. Завершение вызова добавляет начисление в той же транзакции. [SQL][schema] · [setup][setup] · [seed][seed] · [запросы][queries] · [словарь][dictionary] |
| FastAPI и React | T-52 endpoints, экраны резерва и доплат, API отчёта/CSV, подтверждение выхода и симулятор телефона остаются Planned. Проверены зарегистрированные роутеры, вызовы SQL, клиент API и навигация по ролям. [FastAPI][routers] · [регистрация][registration] · [React][pages] |
| Alert Service | Worker вызывает `sp_EscalateAlert` для кандидатов на смене (`Available`/`Busy`). При отсутствии кандидата оставляет сигнал в прежнем состоянии. Роль сервиса может выполнить ранжирование T-52, worker его пока не использует. [Worker][worker] · [права T-52][grants] |
| Corridor Board | Существующий `outside_call` означает эскалацию к сотруднику вне назначений палаты. Связь с журналом вызовов и отдельный ограниченный статус резерва относятся к Planned (T-57). [Сводка][board-view] · [API][board-router] |
| Backup/restore | Полный дамп и чистое восстановление перенесли четыре таблицы и их записи, представления, routines, индексы, trigger и ACL. Штатный `check-backup.sh` проверяет конкретные объекты предыдущих задач. [Прогон T-44](t44-backup-followup.md#t-52--прогон-2-декабря-2026) |

Связь с T-50/T-59 описана в [архитектуре](../architecture.md#610-резерв-вызов-и-доплата-t-52)
и [диаграммах](../sequence-diagrams.md#12-резерв-вызов-и-доплата-t-52t-57).
Динамические проверки выполнены на PostgreSQL 17.11 в двух одноразовых
контейнерах без сети и опубликованных портов. Данные и сокеты изолированы,
хранилище PostgreSQL — отдельный tmpfs каждого контейнера. Исходные данные —
учебный seed и синтетические записи. Штатный SQL-набор прошёл дважды
(`232 PASS`, из них 17 проверок T-52, `ALL TESTS PASSED`).
Чистый `setup.sql`, `demo.sql`, `05_queries.sql` и повторный `setup.sql`
проверены в лаборатории. [Тесты][suite]

## Findings

| ID | Severity | Status | Affected component |
|---|---|---|---|
| [T52-01](#t52-01--повтор-миграции-удаляет-данные-и-зависимости) | High | Confirmed | Миграция T-52 |
| [T52-02](#t52-02--защита-surchargelog) | Informational | Confirmed | Граница прав `SurchargeLog` |
| [T52-03](#t52-03--историческое-представление-читает-текущий-тариф) | Medium | Confirmed | История в `vw_NurseSurchargeSummary` |
| [T52-04](#t52-04--параметры-автора-не-связаны-с-личностью-сеанса) | Medium | Confirmed | SQL-атрибуция управления резервом, вызова и начисления |
| [T52-05](#t52-05--начисление-принимает-правило-другого-типа) | Medium | Confirmed | Совместимость тарифа и вызова |
| [T52-06](#t52-06--часы-и-денежные-суммы) | Medium | Confirmed | Точность и конечность чисел |
| [T52-07](#t52-07--состав-резерва-окно-и-условия-доплаты) | Informational | Business decision required | Допуск к вызову и правила оплаты |
| [T52-08](#t52-08--двойная-запись-и-частичное-изменение-состояния) | Informational | Not reproduced | Параллельные вызовы и начисления, откат |
| [T52-09](#t52-09--пробелы-автоматической-проверки-восстановления) | Low | Confirmed | T-44, CI |
| [T52-10](#t52-10--public-execute-у-функции-триггера) | Informational | Confirmed | ACL вспомогательной trigger-функции |

### T52-01 — повтор миграции удаляет данные и зависимости

- **High · Confirmed.** Миграция `db/migrations/20261202_reserve_and_surcharges.sql:3–22`
  включает `db/08_reserve_surcharges.sql:7–19`, который выполняет четыре
  `DROP TABLE … CASCADE`. Оба файла на [SHA реализации][implementation].
  [Миграция][migration] · [DROP][drop]
- **Preconditions / reproduction.** На старой базе выполнить миграцию через
  `psql -X -v ON_ERROR_STOP=1 -f db/migrations/20261202_reserve_and_surcharges.sql`.
  В одноразовой базе добавить резерв для `NURSE-05` и `NURSE-02` от
  `NURSE-10`, вызвать `NURSE-05` в палату 101, начислить за 2 часа по
  `RULE-EMERG`. Добавить синтетическое правило, изменить множитель исходного
  правила и создать view на `SurchargeLog` и FK из отдельной таблицы. Повторить
  команду. Для теста ошибки вставить `SELECT 1 / 0` сразу после четырёх DROP
  в временную копию подключаемого SQL и выполнить копию миграции.
- **Expected.** Additive migration добавляет схему и исходные правила.
  Повторный запуск безопасен либо останавливается до изменения данных.
  При ошибке данные откатываются, а запуск возвращает ненулевой код.
- **Actual.** Первый запуск сохранил все 13 прежних таблиц по количествам и
  хэшам полного набора упорядоченных строк. Повторный успешный запуск удалил
  записи и зависимости, пересоздал таблицы и последовательности, сбросил
  правила к начальным значениям. При ошибке транзакция сработала в обоих
  режимах; `ON_ERROR_STOP=1` дал код `3`, по умолчанию `psql` продолжил
  читать команды в aborted transaction и завершился с кодом `0`.

| Состояние | `NurseReserve` | `OffShiftCallout` | `SurchargeLog` | `SurchargeRule` | Зависимости |
|---|---|---|---|---|---|
| До первого применения на старой БД | — | — | — | — | — |
| После первого применения | 0 | 0 | 0 | 4 исходных, `RULE-EMERG` ×1.50 | — |
| До повтора и теста ошибки | 2: `1, 2` | 1: `1` | 1: `1` → вызов `1`, 5 500.00 KZT | 5: исходные + `RULE-SYNTH`, `RULE-EMERG` ×1.90 | `review_dependency`, `review_ref_fk`, строка ссылки `1` |
| После ошибки, оба режима `psql` | 2: `1, 2` | 1: `1` | 1: `1`, 5 500.00 KZT | 5, множитель ×1.90 | View, FK и строка сохранены |
| После успешного повтора | 0 | 0 | 0 | 4, `RULE-SYNTH` удалено, множитель ×1.50 | View и FK удалены; таблица ссылки и её строка `1` остались |

Исходные коды: `RULE-EMERG`, `RULE-ICU`, `RULE-NIGHT`, `RULE-WKND`.
Старые записи `Patient`/ `Admission` с ID `52001` и `LoginThrottle`
`SYNTH-T52` сохранились. До и после первого запуска: 9 пациентов,
7 госпитализаций, 5 палат, 6 медсестёр, 7 назначений, 6 оповещений,
17 событий, 3 записи персонала, 1 запись блокировки, остальные 4
старые таблицы пусты. Среди прежних таблиц повтор сохранил снимок,
сделанный уже после создания вызова и назначения.

- **Impact.** Потеря данных начислений и истории после повторного запуска
  миграции оператором на уже использованной T-52 базе. Зависимые отчёты могут
  исчезнуть, а внешняя таблица — сохранить строки без проверяемой ссылки.
- **Recommended remediation / owner.** Nurali: оставить очистку в локальном
  `setup.sql`, выделить версионированную транзакционную миграцию с
  недеструктивным DDL и явным `ON_ERROR_STOP` в entry point/runner.
  Защитить регистрацию версии от параллельных запусков, согласовать существующую
  схему по проверкам и `ALTER`, хранить исходные правила через
  `INSERT … ON CONFLICT DO NOTHING`. Для уже развёрнутой схемы применять
  отдельную forward-миграцию. Добавить тест upgrade → данные → replay →
  сравнение строк, sequence, ACL и зависимостей, плюс принудительный откат.

### T52-02 — защита SurchargeLog

- **Informational · Confirmed.** `db/08_reserve_surcharges.sql:100–131,507–531`,
  [SHA реализации][implementation]. [Таблица, индекс и триггер][journal] · [ACL][grants]
- **Preconditions / reproduction.** Проверить прямой INSERT, UPDATE, DELETE и
  TRUNCATE по матрице ниже. В одноразовой базе повторить UPDATE и DELETE
  существующей строки `1` от владельца. Сравнить число записей внутри и
  после транзакции с TRUNCATE. Выполнить INSERT под владельцем для активного
  вызова `4` и отдельный дубль для уже начисленного вызова `1`.
- **Expected.** Клиенты пишут начисление через процедуру; уникальный индекс
  допускает одну строку на вызов; row trigger блокирует UPDATE/DELETE.
  Административные полномочия требуют собственной защиты.
- **Actual / impact.** Все прикладные роли получили `42501` для прямых записей
  в таблицу. Владелец с включённым триггером получил `P0001` при UPDATE/DELETE.
  TRUNCATE удалось и администратору, и выделенному владельцу без
  SUPERUSER: число строк `1 → 0 → 1` после ROLLBACK. Административный INSERT
  для вызова `4` принял формально допустимую строку с другими NurseID и
  типом правила, без завершения вызова; ограничители сверяют внешние ключи
  и суммы по отдельности. Дубль для вызова `1` получил `23505`. Владелец
  может изменить DDL и триггер. Защита от прикладных ролей и административная
  гарантия хранения требуют разных средств контроля.
- **Recommended remediation / owner.** Nurali: оставить приложение с правами
  выполнения процедур, отделить роль владельца и доступ миграций, контролировать
  административные операции и проверять восстановление. При необходимости
  отдельно определить аудит административных правок и модель корректировок.

### T52-03 — историческое представление читает текущий тариф

- **Medium · Confirmed.** `db/08_reserve_surcharges.sql:155–178,474–499`,
  [SHA реализации][implementation]. [View][summary] · [запись расчёта][calc-write]
- **Preconditions / reproduction.** Прочитать `SurchargeID=1` из
  `vw_NurseSurchargeSummary`, изменить имя и множитель `RULE-ICU` под
  владельцем внутри транзакции, перечитать строку, откатить изменение.
- **Expected.** Историческая сводка воспроизводит параметры утверждённого начисления.
- **Actual / impact.** Имя «ICU Critical Care Callout» сменилось на «Synthetic
  renamed ICU», множитель `2.00 → 2.50`. Исторический итог `18 000.00 KZT`
  и текст `CalculationNote` с ×2.00 сохранились. Отчёт показывает параметры,
  расходящиеся с начисленной суммой.
- **Recommended remediation / owner.** Nurali: сохранять неизменяемую версию
  правила либо структурированный снимок применённых имени, ставки, множителя и
  бонуса. Покрыть изменение живого каталога тестом на историческую сводку.

### T52-04 — параметры автора не связаны с личностью сеанса

- **Medium · Confirmed.** `db/08_reserve_surcharges.sql:230–283,291–320,331–405,415–443,484–499`
  ([SHA реализации][implementation]); `backend/app/auth.py:27–42,80–110`
  и `backend/app/routers/assignments.py:151–174` ([SHA базы][main]).
  [Управление резервом][actor] · [Вызов][caller] · [Начисление][approver] ·
  [Сессия][auth] · [Пример назначений][assignments]
- **Preconditions / reproduction.** SQL-сеанс с `SET LOCAL ROLE medbase_head_nurse`,
  два синтетических HeadNurse (`NURSE-10`, `NURSE-T52-HEAD)). Вызвать
  процедуры с NULL, отсутствующим ID, ID обычной медсестры и ID второго
  HeadNurse. Проверить `AddedByNurseID`, `CalledByNurseID`,
  `ApprovedByNurseID`, затем деактивировать резерв другим HeadNurse.
- **Expected.** Роль даёт доступ к операции, персональный автор действия
  однозначно связан с аутентифицированным сотрудником.
- **Actual / impact.** NULL, неизвестный ID и `Nurse` отвергаются во всех
  четырёх процедурах. Сессия `medbase_api | medbase_head_nurse` принимает
  существующий ID любого HeadNurse: тестовые записи получили
  `NURSE-T52-HEAD`. `sp_RemoveFromNurseReserve` только проверяет
  `ActorNurseID` и деактивирует строку, автора удаления в ней не сохраняет
  (`IsActive=false`, остаётся прежний `AddedByNurseID`).
  Доказательство относится к SQL-границе общей роли; HTTP интеграция T-52
  запланирована. В SQL также прошёл вызов самим себя из `OffShift` (вызов
  `5`), хотя в предложенном потоке решения 23 самовызов исключается.
- **Recommended remediation / owner.** Rishat: проверять `HeadNurse` через
  `require_roles`, брать персональный ID из проверенной сессии
  (`user.account_id`) и передавать его как `ActorNurseID`,
  `CalledByNurseID` или `ApprovedByNurseID` в параметризованный CALL под
  `SET LOCAL ROLE medbase_head_nurse`. Поля запроса описывают цель действия,
  а схему запроса проверять на попытку передать ID автора. В scope проверки
  включить две учётки HeadNurse, 401/403 и тест самовызова при внедрении
  решения 23. Nurali: предусмотреть аудит деактивации и явно определить,
  какой доверенный источник подтверждает SQL-атрибуцию (при общей DB-роли
  PostgreSQL доверяет серверу, устанавливающему контекст).

### T52-05 — начисление принимает правило другого типа

- **Medium · Confirmed.** `db/08_reserve_surcharges.sql:48–56,67–83,449–482`,
  [SHA реализации][implementation]. [Типы][types] · [выбор правила][calc-read]
- **Preconditions / reproduction.** Активный вызов `4` типа
  `EMERGENCY_CALLOUT`. Как HeadNurse завершить за `2` часа с активным
  `RULE-NIGHT`, сравнить типы, правило и итог через view или join.
- **Expected.** Типы совпадают либо явно разрешённая командой совместимость
  проверяется и сохраняется как часть расчёта.
- **Actual / impact.** `RULE-NIGHT` имеет `NIGHT_SHIFT`, но процедура
  перевела вызов в `COMPLETED` и записала `7 750.00 KZT` вместо
  `5 500.00 KZT` по `RULE-EMERG` в той же синтетической конфигурации.
  Несуществующее и неактивное правило отдельно отклоняются. Общий enum обоих
  столбцов проверяет отдельные значения, но не их согласованность.
- **Recommended remediation / owner.** Nurali: сверить типы при начислении
  и добавить тесты на несовпадение. Если команда разрешит исключения,
  описать допустимые комбинации или утверждённый override и аудит.

### T52-06 — часы и денежные суммы

- **Medium · Confirmed.** `db/08_reserve_surcharges.sql:83–86,100–115,445–447,474–499`,
  [SHA реализации][implementation]. [Хранимые часы][hours] ·
  [суммы журнала][journal] · [расчёт и запись][calc-write]
- **Preconditions / reproduction.** Использовать активный вызов `4` и
  `RULE-EMERG`. Под HeadNurse передать часы из таблицы ниже, откатывать
  каждую успешную пробу. Сверить `WorkedHours`, `CalculationNote` и
  итоговую сумму, отдельно проверить отсутствие частичных изменений после отказа.
- **Expected.** Конечные положительные часы и конечные суммы, одно значение
  часов в хранимой записи и расчёте. Превышение допустимых границ отклоняется.
- **Actual / impact.** Сумма считается из исходного NUMERIC, а часы
  хранятся с масштабом 2. Отчёт с 1.24 часа сам по себе не объясняет итог от
  1.235 часа. SQL NUMERIC `NaN` сохранился в часах, базе и итого при
  успешном завершении — расчёт не пригоден к использованию.

| Вход | Наблюдение |
|---|---|
| `0` / `-1` | `P0001`, часы должны быть положительными |
| `0.004` | `23514`: после округления для столбца часы нулевые |
| `1.25` | 1.25 ч, база 1 562.50 KZT, итог 4 562.50 KZT |
| `1.235` | Вызов хранит 1.24 ч, формула сохраняет 1.235 ч, база 1 543.75 KZT, итог 4 543.75 KZT |
| `999.99` | Допустимо для типа, итог 1 252 987.50 KZT; рабочий предел отдельно в T52-07 |
| `999.995` / `1000` | `22003`, не помещается в `NUMERIC(5,2)` |
| `NaN` | Вызов `COMPLETED`, часы, база и итог — `NaN` |

- **Recommended remediation / owner.** Nurali: отклонять нечисловые/неконечные
  значения на границах процедуры и ограничениями схемы. Рекомендовать одну
  политику точности для входа, хранения и формулы, с тестами по обе стороны
  границ округления. Rishat: валидировать тот же контракт в FastAPI.

### T52-07 — состав резерва, окно и условия доплаты

- **Informational · Business decision required.**
  `db/08_reserve_surcharges.sql:24–40,185–224,262–283,375–406,445–459`;
  [SHA реализации][implementation]. [Резерв][reserve] · [Ранжирование][rank] ·
  [Вызов][call-write] · [Решения 20 и 23](../decisions.md)
- **Preconditions / reproduction.** Вызвать `OffShift` сотрудника без
  активной записи резерва. Повторить с активной записью и окном
  `00:00–00:01` при `CalledAt=17:32 UTC`, сохранить произвольный текст
  как окно. Проверить вызов `Available`, завершение отсутствующего
  вызова, завершение ещё раз и один большой конечный ввод часов.
- **Expected.** Известные технические ограничения действуют; команда
  определяет, какие дополнительные условия должны быть обязательными.
- **Actual / impact.** Вызов `6` для `NURSE-02` без активного резерва
  создан с NULL `ReserveID`. Вызов `7` с указанным окном прошёл в 17:32 UTC
  с заполненным `ReserveID`; `ShiftWindow` принимает произвольный текст.
  Ранжирование выдаёт активный резерв целиком, сортируя `OffShift` первым.
  Вызов `Available`, отсутствующий вызов (`52099`) и повторное завершение
  (`1`) отклонены. Верхняя допустимая граница рабочего времени не утверждена.
- **Recommended remediation / owner.** Nurali и Rishat с Kuanyshbek:
  подтвердить, допустимы ли вызовы вне активного резерва и окна, формат,
  часовой пояс и переход через полночь, предел часов, минимальный отдых и
  условия подтверждения выхода. Реализовать и проверять только согласованные
  ограничения. Технические дефекты расчёта уже выделены в T52-05 и T52-06.

### T52-08 — двойная запись и частичное изменение состояния

- **Informational · Not reproduced.**
  `db/08_reserve_surcharges.sql:89–92,113–115,361–405,449–499`,
  [SHA реализации][implementation]; `db/02_procedures.sql:616–648,662–670`,
  [SHA базы][main]. [Вызов][call-write] · [Начисление][calc-read] ·
  [Назначение][ward-assign]
- **Preconditions / reproduction.** Два соединения в READ COMMITTED с
  `SET LOCAL ROLE medbase_head_nurse`. A выполняет CALL и задерживает
  COMMIT, затем B выполняет CALL. Зафиксировать `pg_blocking_pids` и
  `pg_stat_activity.wait_event` на B до COMMIT A. Для отката использовать
  естественный отказ назначения и отдельный синтетический BEFORE INSERT
  trigger, который возвращает ошибку при записи доплаты после UPDATE.
- **Expected.** По одному активному вызову и начислению, либо согласованный
  откат всех записей, относящихся к отказавшей операции.
- **Actual / impact.** Повторы сериализовались. Оба ожидающих сеанса имели
  один блокирующий PID и `Lock/transactionid`. В проверенных сценариях
  двойная запись, частичное изменение и deadlock не воспроизвелись.

| Проверка | Наблюдение и итог |
|---|---|
| Два вызова `NURSE-02`, A → палата 101, B → 102 | A создала `CalloutID=9`; B дождалась и получила `P0001` (уже `Available`). Итог 1 запись `ACTIVE` в 101 |
| Два начисления `CalloutID=4`: 2 ч, затем 3 ч | A записала 5 500.00 KZT. B дождалась и получила `P0001` (`COMPLETED`). Итог 1 начисление, 2.00 ч |
| Назначение отклонено после создания вызова | Подготовка: `NURSE-01` — действующая основная в 101, временно `OffShift`. Вложенная процедура отказала в понижении основной. После отката к savepoint: `OffShift`, 0 вызовов, 1 исходное назначение, 0 новых логов. После внешнего ROLLBACK: исходный `Available`, 0 вызовов |
| INSERT доплаты отклонён после UPDATE | Синтетический trigger увидел `COMPLETED` и вернул `P0001`. После savepoint и внешнего ROLLBACK: вызов `4` снова `ACTIVE`, часы и дата завершения NULL, 0 начислений на вызов |

Вызов блокирует `Ward → Nurse` через `FOR UPDATE`, а вложенное назначение
снова берёт блокировку той же палаты. Начисление сначала блокирует строку
`OffShiftCallout`; правило читается обычным SELECT. Частичный уникальный
индекс на активный вызов и уникальный индекс журнала страхуют оба
инварианта. Объёма тестов достаточно для указанных пар операций; остальные
сочетания, в том числе параллельные изменения резерва или правил, отдельно
не проверялись. Последовательности PostgreSQL могут продвигаться при rollback.

- **Recommended remediation / owner.** Nurali: сохранить порядок блокировок
  в будущих процедурах, закрепить парные тесты и атомарность rollback в CI.
  Rishat: сохранять одну транзакцию на операцию и проверять ответы при
  параллельных запросах после добавления API.

### T52-09 — пробелы автоматической проверки восстановления

- **Low · Confirmed.** `scripts/backup-db.sh:29–34`,
  `scripts/restore-db.sh:35–49`, `scripts/check-backup.sh:51–90,123–134,167–177`,
  [SHA базы][main]. [Дамп][backup] · [Восстановление][restore] ·
  [Проверки схемы][backup-schema] · [Роли и контроли][backup-rights]
- **Preconditions / reproduction.** В отдельном PostgreSQL 17.11 сделать дамп
  штатным `backup-db.sh` и восстановить в новый кластер штатным
  `restore-db.sh`. Сверить строки и определения T-52, ACL и работу триггера.
  Найти проверки этих сущностей в `verify_schema_and_data` и
  `verify_rights`. [Подробности прогона](t44-backup-followup.md#t-52--прогон-2-декабря-2026)
- **Expected.** Автопроверка восстановления обнаруживает отсутствие записей
  начисления и вызова, представлений, routines, триггеров и ожидаемых прав T-52.
- **Actual / impact.** Ручная сверка чистого восстановления подтвердила
  сохранность. Автоскрипт при этом проверяет минимум восемь таблиц, две
  прежние view, наличие пациентов/палат и прежние права. Потерю конкретного
  объекта T-52 или неправильный GRANT T-52 эти утверждения не выявляют.
- **Recommended remediation / owner.** Nurali: добавить проверку строк
  по известным ID, определений объектов, значений sequence, успешных и
  запрещённых действий после restore. Негативные контроли — потерянная
  запись, отключённый триггер и лишний GRANT на начисления.

### T52-10 — PUBLIC EXECUTE у функции триггера

- **Informational · Confirmed.** `db/08_reserve_surcharges.sql:120–131,507–513`,
  [SHA реализации][implementation]. [Trigger-функция][journal] · [REVOKE][grants]
- **Preconditions / reproduction.** Войти под пробной ролью без членств и
  явных GRANT. Проверить `has_function_privilege` и сделать прямой SELECT
  функции `fn_SurchargeLogIsAppendOnly()`.
- **Expected.** Внутренняя функция триггера имеет минимальные явные права.
- **Actual / impact.** Эффективный `EXECUTE` наследуется от PUBLIC. PostgreSQL
  отверг прямой вызов с `0A000` («trigger functions can only be called as
  triggers»). Права на журнал и прикладные операции из этого GRANT не следуют.
- **Recommended remediation / owner.** Nurali: явно отозвать EXECUTE у
  PUBLIC и проверить работу установленного триггера и права после restore.

## RBAC matrix

Каждая ячейка отражает effective ACL. `S` — SELECT; `E` — EXECUTE; `—` —
нет права. На все шесть relation у перечисленных ролей отсутствуют
`INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`. Для процедур и функций применяется EXECUTE.
[Роли и членство][roles] · [Основные права][base-grants] · [T-52 ACL][grants]

| Роль | NurseReserve | OffShiftCallout | SurchargeRule | SurchargeLog | vw_NurseReserveRoster | vw_NurseSurchargeSummary |
|---|---|---|---|---|---|---|
| `medbase_api` без SET ROLE | — | — | — | — | — | — |
| `medbase_nurse` | — | — | S | — | S | — |
| `medbase_head_nurse` | S | S | S | S | S | S |
| `medbase_doctor` | — | — | — | — | — | — |
| `medbase_admissions` | — | — | — | — | — | — |
| `medbase_public_staff` | — | — | — | — | — | — |
| `medbase_alert_service` | — | — | — | — | — | — |
| `medbase_board` | — | — | — | — | — | — |
| `PUBLIC` | — | — | — | — | — | — |

| Роль | fn_GetAvailableReserveNurses | sp_AddToNurseReserve | sp_RemoveFromNurseReserve | sp_CallOutOffShiftNurse | sp_CompleteCalloutAndAccrueSurcharge | fn_SurchargeLogIsAppendOnly |
|---|---|---|---|---|---|---|
| `medbase_api` без SET ROLE | — | — | — | — | — | E* |
| `medbase_nurse` | — | — | — | — | — | E* |
| `medbase_head_nurse` | E | E | E | E | E | E* |
| `medbase_doctor` | — | — | — | — | — | E* |
| `medbase_admissions` | — | — | — | — | — | E* |
| `medbase_public_staff` | — | — | — | — | — | E* |
| `medbase_alert_service` | E | — | — | — | — | E* |
| `medbase_board` | — | — | — | — | — | E* |
| `PUBLIC` | — | — | — | — | — | E* |

`E*` — доступ на уровне ACL; прямой SQL-вызов всегда отклоняется (`0A000`).
Проверены 324 операции (9 ролей × (6 объектов × 5 действий + 6 routines))
с отдельными savepoint, и соответствующие `has_table_privilege` /
`has_function_privilege`. Тесты использовали логин `medbase_api` и реальные
`SET LOCAL ROLE`; PUBLIC проверена логином без членств. Запреты прямых
действий на таблицах и запрещённый EXECUTE вернули `42501`. DML на JOIN
views вернул `55000`, TRUNCATE views — `42809`. Под HeadNurse успешные
CALL подтверждены на резерве, вызове и начислении; обычная медсестра
читает roster и правила. Alert Service выполнил ранжирование, включая
запись с сотрудником на смене (статус влияет на порядок, см. T52-07).
SQL-проверка измеряет роль после входа и не моделирует сетевой допуск.

[implementation]: https://github.com/Theleriz/Hospital-Ward-Management/commit/bdcf502634948ba254a87ac2142b2f4d9818387d
[main]: https://github.com/Theleriz/Hospital-Ward-Management/commit/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2
[previous]: https://github.com/Theleriz/Hospital-Ward-Management/commit/a8e28ea53c03ec9559c12d8e2476dc8a64f3e85b
[schema]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql
[setup]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/setup.sql#L7-L29
[seed]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/04_seed.sql#L146-L188
[queries]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/05_queries.sql#L88-L105
[dictionary]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/docs/data-dictionary.md#L232-L243
[suite]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/tests/test_hospital_ward.sql#L963-L1047
[routers]: https://github.com/Theleriz/Hospital-Ward-Management/tree/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/backend/app/routers
[registration]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/backend/app/main.py#L56-L65
[pages]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/frontend/src/App.tsx#L40-L101
[worker]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/backend/app/escalation.py#L54-L114
[board-view]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/db/03_security.sql#L58-L78
[board-router]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/backend/app/routers/board.py
[migration]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/migrations/20261202_reserve_and_surcharges.sql#L3-L22
[drop]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L7-L19
[reserve]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L24-L40
[types]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L48-L83
[hours]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L79-L86
[journal]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L100-L131
[summary]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L155-L178
[rank]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L185-L224
[actor]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L230-L323
[caller]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L331-L359
[call-write]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L361-L406
[approver]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L415-L447
[calc-read]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L449-L482
[calc-write]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L474-L499
[grants]: https://github.com/Theleriz/Hospital-Ward-Management/blob/bdcf502634948ba254a87ac2142b2f4d9818387d/db/08_reserve_surcharges.sql#L507-L531
[base-grants]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/db/03_security.sql#L96-L148
[roles]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/db/00_roles.sql#L34-L49
[auth]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/backend/app/auth.py#L80-L110
[assignments]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/backend/app/routers/assignments.py#L151-L174
[ward-assign]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/db/02_procedures.sql#L616-L670
[backup]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/scripts/backup-db.sh#L29-L34
[restore]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/scripts/restore-db.sh#L35-L49
[backup-schema]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/scripts/check-backup.sh#L51-L90
[backup-rights]: https://github.com/Theleriz/Hospital-Ward-Management/blob/4e5a5ee9b72062a11cc9cc083f8be7598aa494a2/scripts/check-backup.sh#L123-L177
