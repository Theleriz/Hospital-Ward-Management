# Критерии приёмки (T-04)

**Проект:** Hospital Ward Management System, команда MedBase
**Автор:** Chinaliyev Baigel (Acceptance Criteria & Testing)
**Основа:** [requirements.md](requirements.md) (UC-1 — UC-8, FR-01 — FR-31, NFR-01 — NFR-06, BR-01 — BR-10), [decisions.md](decisions.md)
**Результаты проверки:** [test-report.md](test-report.md) (T-40, T-42)

## Как читать

Каждый критерий записан как **Given / When / Then**: исходное состояние, действие, ожидаемый результат.
**П** — позитивный критерий (система делает то, что должна), **Н** — негативный (система отказывает или ничего не меняет).
В колонке «Проверка» указан автоматический тест, который проверяет критерий. Тест пишется по критерию, а не наоборот: если тест не проходит, критерий не выполнен.

Где лежат тесты:

| Слой | Где | Чем запускается |
|---|---|---|
| БД | `db/tests/test_hospital_ward.sql`, разделы 0 — 15 | `scripts/check-db.sh`, CI `db-check` |
| Backend API | `backend/tests/test_*.py` | `pytest`, CI `backend-tests` |
| Экраны | `frontend/src/*.test.tsx` | `vitest`, CI `frontend-build` |
| В браузере | `frontend/e2e/*.spec.ts` | Playwright, CI `system-start` |

Данные для проверки — тестовые учётные записи и палаты из `db/04_seed.sql`: палаты 101 — 104, медсёстры `BADGE-1001` — `BADGE-1005`, старшая медсестра `BADGE-1010`, приёмное отделение `BADGE-2001`, прочий персонал `BADGE-3001`.

---

## UC-1. Регистрация и госпитализация пациента

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-1.1 | П | Сотрудник приёмного отделения вошёл, в палате есть свободное место | Регистрирует нового пациента (ФИО, дата рождения) и кладёт в палату | Пациент в списке госпитализированных, занятость палаты выросла на 1 (FR-01, FR-02) | `test_admissions.py::test_admit_new_patient`; SQL раздел 4 |
| AC-1.2 | П | Пациент уже лежал в больнице раньше | Сотрудник ищет его по телефону | Находится существующая карточка, дубль не создаётся | `test_returning_patient_is_found_by_phone` |
| AC-1.3 | Н | Палата заполнена | Сотрудник пытается положить туда пациента | Отказ с понятным сообщением, данные не меняются (FR-03, BR-01) | `test_admit_to_full_ward_is_refused`; SQL раздел 2 |
| AC-1.4 | Н | Пациент уже госпитализирован | Его пытаются госпитализировать второй раз | Отказ с предложением сделать перевод (FR-04, BR-02) | `test_admit_already_admitted_patient_asks_for_transfer`; SQL раздел 1 (UNIQUE) |
| AC-1.5 | Н | — | Запрос с пустым ФИО, неверной датой или несуществующей палатой | 422 / 404, ничего не создаётся | `test_admit_rejects_invalid_input`, `test_admit_to_unknown_ward` |
| AC-1.6 | Н | Вошла медсестра или прочий персонал, или никто не вошёл | Открывает приёмное отделение | 403 / 401 (BR-07) | `test_other_roles_cannot_use_the_admissions_desk`, `test_admissions_desk_requires_login` |

## UC-2. Перевод пациента

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-2.1 | П | Пациент лежит в палате 102, в 103 есть место | Перевод в 103 | Старая госпитализация закрыта, новая открыта в одной транзакции (FR-05, FR-06) | `test_transfer_to_another_ward`; SQL раздел 3 |
| AC-2.2 | Н | Палата назначения заполнена | Перевод | Отказ, пациент остаётся в прежней палате (FR-07) | `test_transfer_to_full_ward_is_refused` |
| AC-2.3 | Н | — | Перевод в ту же палату или пациента, которого нет в больнице | Отказ, данные не меняются | `test_transfer_to_the_same_ward_is_refused`, `test_transfer_of_patient_not_admitted` |

## UC-3. Выписка

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-3.1 | П | Пациент госпитализирован | Выписка | Записана дата выписки, статус Discharged, койка освободилась (FR-08, FR-09) | `test_discharge`; SQL раздел 9 |
| AC-3.2 | Н | У пациента нет активной госпитализации | Выписка | Отказ (FR-10) | `test_discharge_of_patient_not_admitted`; SQL раздел 9 |
| AC-3.3 | П | — | Полный цикл: госпитализация → перевод → выписка | Занятость палат на каждом шаге совпадает со списком пациентов | `test_patient_admission_transfer_discharge_lifecycle` |

## UC-4. Занятость палат и табло в коридоре

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-4.1 | П | Любой вошедший сотрудник | Открывает табло палат | Вместимость, занято, свободно по каждой палате; свободно = вместимость − активные госпитализации (FR-11, FR-12) | `test_every_role_sees_the_ward_board`, `test_board.py::test_occupancy_follows_admissions` |
| AC-4.2 | Н | Прочий персонал или табло в коридоре | Смотрит занятость | Нет ни одного поля с данными пациента (FR-13, NFR-03) | `test_ward_board_has_no_patient_data`, `test_summary_has_no_patient_data_and_no_names`, `test_summary_has_only_the_agreed_fields`; SQL раздел 12 |
| AC-4.3 | П | Табло на отдельном порту в коридоре | Появился новый вызов, потом его подтвердили | Вызов появился на табло без данных пациента и исчез после подтверждения | e2e `corridor-board.spec.ts`; `test_new_alert_appears_and_acknowledged_alert_disappears` |
| AC-4.4 | Н | Запрос к табло снаружи внутренней сети | Открывает табло | Отказ без данных; порт табло не отдаёт приложение персонала, и наоборот | `test_outside_addresses_are_refused_without_data`, `test_forged_real_address_from_outside_is_ignored`; e2e `corridor-board.spec.ts` |
| AC-4.5 | П | Связь с сервером пропала | Табло ждёт | Табло показывает потерю связи и восстанавливается само | e2e «the board shows a lost connection and recovers by itself» |

## UC-5. Создание и показ вызова

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-5.1 | П | Симулятор включён | Монитор или кнопка вызова создаёт вызов для палаты | Вызов с приоритетом LOW / HIGH / CRITICAL назначен основной медсестре палаты (FR-14 — FR-16, BR-04) | `test_simulated_alert_reaches_the_ward_nurse`; SQL раздел 5 |
| AC-5.2 | П | У медсестры несколько вызовов | Открывает пост | Вызовы отсортированы: CRITICAL первыми (FR-17) | `test_critical_alerts_come_first` |
| AC-5.3 | Н | Приоритет не из списка, палата неизвестна, пациент из другой палаты | Создать вызов | Отказ (BR-04) | `test_simulator_refuses_unknown_ward`, `test_simulator_refuses_patient_from_another_ward`; SQL раздел 1 (CHECK) |
| AC-5.4 | П | Основная медсестра палаты не на смене | Новый вызов | Уходит дополнительной медсестре на смене; если никого нет — помечен «не назначен» | `test_alert_goes_to_the_new_primary_nurse_when_primary_is_off_shift`, `test_alert_without_nurse_on_shift_is_unassigned` |
| AC-5.5 | П | Вызов HIGH или CRITICAL | Появился на посту | Звук и подсветка (FR-18) | ручная проверка на демо, см. test-report §5 |
| AC-5.6 | П | — | NEWS2 / PEWS / MEWS по показателям пациента | Приоритет считается сервером по таблицам шкал, неполные данные — «нужна проверка» без вызова | `test_news2*.py`, `test_pews*.py`, `test_maternal_mews*.py`, `test_priority_rules.py` |

### Повтор сигнала (decisions.md, запись 17)

Одно и то же уведомление не должно появляться на посту 2 — 3 раза: повтор засчитывается открытому вызову.

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-5.7 | П | Есть открытый вызов из палаты 101 (кнопка вызова, LOW) | Тот же сигнал приходит ещё 2 раза в течение 2 минут | Один вызов, `repeat_count = 3`, одна карточка на посту с отметкой «×3»; API отвечает 200 вместо 201 | `test_same_signal_three_times_is_one_alert_counted_three_times`, `test_post_shows_one_card_with_the_repeat_count`; e2e `alert-repeats.spec.ts`; SQL раздел 14 |
| AC-5.8 | П | Повтор пришёл | — | Описание обновилось на последнее, медсестра и журнал событий не меняются, время повтора записано | `test_repeat_takes_the_latest_description`, `test_repeat_does_not_add_steps_to_the_journal`, `test_repeat_records_when_it_came`, `test_repeat_keeps_the_nurse_of_the_open_alert` |
| AC-5.9 | Н | Другой приоритет, источник, пациент или палата | Сигнал | Это новый вызов, не повтор | `test_another_priority_source_or_patient_is_a_new_alert`, `test_same_signal_in_another_ward_is_a_new_alert` |
| AC-5.10 | Н | Вызов уже подтверждён, или прошло больше 2 минут с последнего повтора | Тот же сигнал | Новый вызов | `test_signal_after_acknowledgement_is_a_new_alert`, `test_signal_after_a_long_pause_is_a_new_alert`, `test_window_counts_from_the_last_repeat_not_from_the_first_signal` |
| AC-5.11 | Н | Два устройства шлют один сигнал в один момент | Параллельные запросы | Ровно один вызов (блокировка в БД) | `test_two_devices_at_the_same_moment_make_one_alert` |

## UC-6. Вход медсестры и подтверждение вызова

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-6.1 | П | Активная учётная запись | Вход по бейджу и PIN | Сессия в HttpOnly-cookie (FR-19, BR-10) | `test_login_with_badge_and_pin`, `test_session_cookie_is_httponly` |
| AC-6.2 | Н | — | Неверный бейдж или неверный PIN | Одинаковое сообщение, не раскрывает, что именно неверно (FR-20) | `test_login_rejected_with_the_same_message` |
| AC-6.3 | Н | 5 неверных PIN подряд | 6-я попытка, даже с верным PIN | Бейдж заблокирован на 5 минут, блокировка переживает перезапуск backend (BR-09) | `test_badge_is_locked_after_too_many_wrong_pins`, `test_login_lockout.py` (14 тестов) |
| AC-6.4 | П | Вызов назначен медсестре или эскалирован ей | Нажимает «Подтвердить» | Записаны кто и когда подтвердил, вызов уходит с поста (FR-21, FR-22) | `test_acknowledge`, `test_escalation_target_can_acknowledge`; SQL раздел 7 |
| AC-6.5 | Н | Чужая палата, медсестра не на смене, вызов уже подтверждён | Подтвердить | Отказ, данные не меняются | `test_nurse_of_another_ward_cannot_acknowledge`, `test_off_shift_nurse_cannot_acknowledge`, `test_acknowledge_twice`, `test_foreign_ward_acknowledgement_is_denied_without_changes` |
| AC-6.6 | П | Медсестра на посту | Меняет статус Available ↔ Busy | Статус сохранён; недопустимый статус — отказ (FR-23) | `test_nurse_changes_status`, `test_invalid_status`; SQL раздел 8 |
| AC-6.7 | Н | Подменённая cookie или клиент пытается сам повысить роль | Запрос | Сессия не принимается, роль не меняется | `test_tampered_session_cookie_is_ignored`, `test_client_cannot_promote_own_role` |

## UC-7. Эскалация

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-7.1 | П | Вызов HIGH / CRITICAL не подтверждён 30 с | Раунд эскалации | Вызов передан другой свободной медсестре, записаны кому и когда (FR-24, FR-26) | `test_escalation_starts_after_30_seconds`, `test_escalation_is_written_to_the_journal`; SQL раздел 6 |
| AC-7.2 | Н | Вызов LOW, свежий (< 30 с) или уже подтверждён | Раунд эскалации | Не эскалируется (FR-25, BR-05) | `test_only_high_and_critical_alerts_are_escalated`, `test_fresh_and_low_alerts_are_not_escalated`, `test_acknowledged_alert_is_not_escalated` |
| AC-7.3 | Н | Есть медсёстры Busy и OffShift | Эскалация | Вызов не уходит медсестре OffShift никогда; Busy — только если свободных нет (FR-27, BR-06) | `test_busy_and_off_shift_nurses_never_receive_an_escalation`, `test_off_shift_nurse_is_never_called_even_when_nobody_else_is_left`, `test_busy_nurse_of_the_ward_is_called_when_nobody_is_free` |
| AC-7.4 | П | Свободны медсёстры этой палаты, этого этажа и другого | Эскалация | Порядок: своя палата → свой этаж → другой этаж → старшая медсестра | `test_escalation_prefers_a_nurse_of_the_same_ward`, `test_escalation_prefers_a_nurse_on_the_same_floor`, `test_free_head_nurse_goes_before_busy_nurses` |
| AC-7.5 | П | Получатель эскалации тоже не ответил | Ещё 30 с | Следующий получатель; каждый на смене вызывается один раз; подтверждение останавливает цепочку | `test_escalated_alert_without_answer_goes_to_the_next_nurse`, `test_escalation_chain_calls_everyone_on_shift_once`, `test_acknowledgement_stops_the_chain` |
| AC-7.6 | П | Два экстренных вызова одновременно | Эскалация | Уходят двум разным медсёстрам | `test_two_emergencies_at_once_go_to_two_different_nurses` |

## UC-8. Отчёт старшей медсестры

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-8.1 | П | Старшая медсестра вошла | Открывает отчёт за период | История вызовов (новые первыми), время реакции = подтверждение − создание, число эскалаций, разбивка по приоритетам и медсёстрам (FR-28 — FR-30) | `test_summary_counts_and_response_times`, `test_history_is_newest_first_with_response_time`, `test_by_priority_lists_every_priority`, `test_by_nurse_shows_who_answered_and_who_missed` |
| AC-8.2 | П | — | Открывает журнал эскалированного вызова | Все шаги CREATED → ASSIGNED → ESCALATED → ACKNOWLEDGED с временем (BR-08) | `test_journal_of_an_escalated_alert` |
| AC-8.3 | П | — | Графики отчёта | Вызовы во времени, время реакции, нагрузка медсестёр строятся по данным отчёта | `ReportCharts.test.tsx` |
| AC-8.4 | Н | Не старшая медсестра или не вошёл | Открывает отчёт | 403 / 401; в отчёте нет данных пациентов (FR-31) | `test_only_head_nurse_sees_the_report`, `test_report_requires_login`, `test_report_has_no_patient_data` |
| AC-8.5 | Н | Неверный период | Запрос | 422 | `test_invalid_period_is_rejected` |

## Назначения медсестёр на палаты (T-51)

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-9.1 | П | Старшая медсестра на экране «Назначения» | Делает медсестру основной для палаты | Прежняя основная остаётся дополнительной; у каждой палаты ровно одна основная | `test_head_nurse_replaces_the_primary_nurse_and_the_old_one_stays_additional`, `test_every_ward_keeps_exactly_one_primary_nurse_after_a_series_of_changes`; SQL раздел 13; `AssignmentsPage.test.tsx` |
| AC-9.2 | П | Основная медсестра сменилась | Новый вызов из палаты | Уходит новой основной, старые вызовы остаются у прежней | `test_new_alert_goes_to_the_new_primary_nurse_and_old_alert_stays`; `test_assignment_alerts.py`; e2e `assignments.spec.ts` |
| AC-9.3 | Н | — | Убрать основную медсестру, назначить медсестру не на смене | Отказ 409 без ошибки сервера, в журнал не пишется | `test_primary_nurse_cannot_be_removed`, `test_off_shift_nurse_cannot_be_made_primary`, `test_refused_change_is_not_written_to_the_journal` |
| AC-9.4 | П | — | Любое изменение | В журнале: кто, когда, что, причина | `test_every_change_is_written_to_the_journal_with_who_when_what` |
| AC-9.5 | Н | Не старшая медсестра | Открывает «Назначения» | 403, пункта меню нет | `test_only_the_head_nurse_may_use_assignments`; e2e «only the head nurse has the Assignments screen» |

## Пересменка одной кнопкой (decisions.md, запись 18)

| ID | Тип | Given | When | Then | Проверка |
|---|---|---|---|---|---|
| AC-10.1 | П | Дневная смена на постах, ночная — не на смене | Старшая медсестра нажимает «Пересменка…», отмечает заступающих и подтверждает | Заступающие на смене, уходящие — не на смене, у каждой палаты основная медсестра из новой смены — одним действием | `test_incoming_shift_comes_on_and_the_outgoing_goes_off`, `test_every_ward_gets_a_primary_nurse_from_the_incoming_shift`; e2e `shift-handover.spec.ts`; SQL раздел 15 |
| AC-10.2 | П | — | Распределение палат | Сначала медсестра, которая знает палату, потом поровну; палата, чья основная остаётся, не трогается | `test_nurse_who_knows_the_ward_is_chosen_first`, `test_wards_nobody_knows_are_shared_out_evenly`, `test_ward_whose_primary_stays_on_is_not_touched` |
| AC-10.3 | П | У уходящей смены есть ожидающие вызовы | Пересменка | Ожидающие вызовы переходят новой основной медсестре, она их видит и подтверждает; эскалированные и подтверждённые не трогаются | `test_waiting_alerts_of_the_outgoing_shift_go_to_the_new_primary`, `test_new_nurse_sees_and_acknowledges_the_moved_alert`, `test_escalated_and_acknowledged_alerts_keep_their_nurse` |
| AC-10.4 | П | — | Пересменка | Каждая смена основной записана в журнал назначений, причина по умолчанию «Пересменка» | `test_every_primary_change_is_in_the_assignment_journal`, `test_default_reason_says_it_was_a_handover` |
| AC-10.5 | Н | Пустой список, неизвестная медсестра, вызывает не старшая медсестра | Пересменка | Отказ, ничего не меняется (проверка и в API, и в процедуре БД) | `test_unknown_nurse_is_rejected_and_nothing_changes`, `test_only_the_head_nurse_hands_over_the_shift`, `test_procedure_refuses_a_bad_shift_and_changes_nothing`, `test_only_the_head_nurse_role_may_run_the_procedure` |

## Нефункциональные требования

| ID | Требование | Критерий | Проверка |
|---|---|---|---|
| AC-N1 | NFR-01, вызов на посту ≤ 2 с | Пост и табло опрашивают сервер каждые 1 — 2 с; измеренная задержка ≤ 2 с | `test_board_asks_for_a_refresh_every_one_to_two_seconds`; измерения в [testing/alert-timing-report.md](testing/alert-timing-report.md) (T-29) |
| AC-N2 | NFR-02, эскалация через 30 — 35 с | Не раньше 30 с, раунды каждые ~2 с | `test_escalation_starts_after_30_seconds`, `test_no_repeat_escalation_within_30_seconds`; alert-timing-report |
| AC-N3 | NFR-03, нет данных пациентов у прочего персонала | 403 в API и запрет в БД, даже если проверку в API убрать | `test_api_permission_matrix`, `test_database_denies_operation_even_without_api_guard`; SQL разделы 10 — 12 |
| AC-N4 | NFR-04, журнал только на добавление | UPDATE / DELETE в `AlertEvent` запрещены всем, включая владельца базы (триггер) | SQL раздел 1 («AlertEvent journal: rows cannot be changed / deleted»), раздел 10 |
| AC-N5 | NFR-05, запуск одной командой | `docker compose up` поднимает БД, backend, интерфейс; вход работает | CI `system-start` |
| AC-N6 | NFR-06, main всегда демонстрируем | Все 4 проверки CI обязательны для слияния | правила ветки, `.github/workflows/ci.yml` |
