"""Educational implementation of NHS England inpatient NPEWS (Nov 2026).

All numeric bands below were transcribed from the four NHS England inpatient
observation charts. Clinical triggers are returned separately from arithmetic.
This is not a diagnostic tool and does not raise or route alerts.
"""

from datetime import date
import math
from app.i18n import tr

VERSION = "NHS-ENGLAND-INPATIENT-NPEWS-2026-11"
SOURCE = "https://www.england.nhs.uk/publication/national-pews-observation-and-escalation-charts/"

AGE_CHARTS = {
    "0_11_MONTHS": {
        "label": "NHS England PEWS: 0–11 месяцев",
        "label_en": "NHS England PEWS: 0–11 months",
        "url": "https://www.england.nhs.uk/wp-content/uploads/2026/11/inpatient-npews-chart-0-11-months.pdf",
    },
    "1_4_YEARS": {
        "label": "NHS England PEWS: 1–4 года",
        "label_en": "NHS England PEWS: 1–4 years",
        "url": "https://www.england.nhs.uk/wp-content/uploads/2026/11/inpatient-npews-chart-1-4-years.pdf",
    },
    "5_12_YEARS": {
        "label": "NHS England PEWS: 5–12 лет",
        "label_en": "NHS England PEWS: 5–12 years",
        "url": "https://www.england.nhs.uk/wp-content/uploads/2026/11/inpatient-npews-chart-5-12-years.pdf",
    },
    "13_PLUS": {
        "label": "NHS England PEWS: 13 лет и старше",
        "label_en": "NHS England PEWS: 13 years and over",
        "url": "https://www.england.nhs.uk/wp-content/uploads/2026/11/inpatient-npews-chart-over-13-years.pdf",
    },
}

def _chart_label(info: dict) -> str:
    return tr(info["label"], info["label_en"])


# Each tuple is (inclusive upper bound, points). Boundaries follow the printed
# band edges in the relevant chart; bands may alternate between scores.
# PEWS chart scores use 0, 1, 2 and 4; no NEWS2 thresholds are shared here.
_RR = {
    "0_11_MONTHS": ((9, 4), (14, 2), (24, 0), (34, 1), (44, 0), (54, 1), (64, 2), (math.inf, 4)),
    "1_4_YEARS": ((9, 4), (14, 2), (34, 0), (44, 1), (54, 2), (math.inf, 4)),
    "5_12_YEARS": ((9, 4), (12, 2), (17, 1), (22, 0), (37, 1), (47, 2), (math.inf, 4)),
    "13_PLUS": ((12, 4), (17, 1), (22, 0), (27, 1), (37, 2), (math.inf, 4)),
}
_HR = {
    "0_11_MONTHS": ((74, 4), (84, 2), (114, 1), (144, 0), (164, 1), (174, 2), (math.inf, 4)),
    "1_4_YEARS": ((54, 4), (64, 2), (94, 1), (134, 0), (144, 1), (164, 2), (math.inf, 4)),
    "5_12_YEARS": ((54, 4), (64, 2), (74, 1), (114, 0), (144, 1), (164, 2), (math.inf, 4)),
    "13_PLUS": ((44, 4), (54, 2), (74, 1), (94, 0), (124, 1), (134, 2), (math.inf, 4)),
}
_SBP = {
    "0_11_MONTHS": ((44, 4), (54, 2), (74, 1), (84, 0), (94, 1), (114, 2), (math.inf, 4)),
    "1_4_YEARS": ((44, 4), (54, 2), (84, 1), (94, 0), (114, 1), (124, 2), (math.inf, 4)),
    "5_12_YEARS": ((64, 4), (74, 2), (94, 1), (104, 0), (114, 1), (124, 2), (math.inf, 4)),
    "13_PLUS": ((74, 4), (84, 2), (94, 1), (114, 0), (124, 1), (134, 2), (math.inf, 4)),
}


def age_on(dob: date, today: date) -> int:
    """Completed years; the 18th birthday is the MedBase scope boundary."""
    return today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))


def chart_for_age(dob: date, today: date) -> str | None:
    if dob > today:
        return None
    age = age_on(dob, today)
    if age >= 18:
        return None
    if age == 0:
        return "0_11_MONTHS"
    if age <= 4:
        return "1_4_YEARS"
    if age <= 12:
        return "5_12_YEARS"
    return "13_PLUS"


def _points(value: int, bands: tuple[tuple[float, int], ...]) -> int:
    for upper, points in bands:
        if value <= upper:
            return points
    raise ValueError("Value cannot be scored")


def _signals(measurements: dict) -> list[str]:
    """Collect independent triggers even when another field blocks scoring."""
    signals = []
    if measurements.get("clinical_intuition") is True:
        signals.append(tr("Клиническая интуиция: персоналу кажется, что ребёнку хуже.", "Clinical intuition: staff feel the child is getting worse."))
    if measurements.get("carer_response") == "W":
        signals.append(tr("Ребёнок/родитель сообщает, что состояние стало хуже.", "The child/parent reports the condition is worse."))
    if measurements.get("sepsis_suspected") is True:
        signals.append(tr("Отдельный сигнал: подозрение на сепсис.", "Separate signal: suspected sepsis."))
    if measurements.get("septic_shock_suspected") is True:
        signals.append(tr("Отдельный сигнал: подозрение на септический шок.", "Separate signal: suspected septic shock."))
    avpu = measurements.get("avpu")
    if avpu == "V":
        signals.append(tr("Отдельный сигнал PEWS: изменённая реакция по AVPU до V.", "Separate PEWS signal: AVPU response changed to V."))
    elif avpu in ("P", "U"):
        signals.append(tr("Отдельный сигнал PEWS: AVPU P/U требует внимания независимо от суммы.", "Separate PEWS signal: AVPU P/U needs attention whatever the total."))
    temperature = measurements.get("temperature")
    if (type(temperature) in (int, float) and math.isfinite(temperature)
            and (temperature >= 38 or temperature < 36)):
        signals.append(tr("Температурный сигнал из раздела THINK! Could this be sepsis?", "Temperature signal from the THINK! Could this be sepsis? section"))
    factors = measurements.get("risk_factors")
    if isinstance(factors, list) and factors and all(isinstance(item, str) for item in factors):
        signals.append(tr("Отмечены дополнительные факторы риска: ", "Additional risk factors marked: ") + ", ".join(factors))
    return signals


def _review(reason: str, *, chart: str | None = None, signals: list[str] | None = None) -> dict:
    info = AGE_CHARTS.get(chart) if chart else None
    return {
        "status": "REVIEW_REQUIRED", "score": None, "component_scores": {},
        "signals": signals or [], "reason": reason, "chart_key": chart,
        "chart_name": _chart_label(info) if info else None,
        "source_url": info["url"] if info else SOURCE, "policy_version": VERSION,
    }


def assess_pews(*, dob: date | None, today: date, ward_type: str | None,
                active_admission: bool, measurements: dict) -> dict:
    """Choose an age chart and calculate only with complete, confirmed input."""
    signals = _signals(measurements)
    if dob is None or dob > today:
        return _review(tr("Не удалось подтвердить возраст пациента.", "Could not confirm the patient's age."), signals=signals)
    chart = chart_for_age(dob, today)
    if chart is None:
        return _review(tr("Возраст или дата рождения не подходят для детского PEWS.", "The age or date of birth does not fit the paediatric PEWS."), signals=signals)
    if not active_admission:
        return _review(tr("Не найдена активная госпитализация пациента.", "No active admission found for the patient."), chart=chart, signals=signals)
    if ward_type != "Paediatrics":
        if ward_type in ("Neonatal", "Maternity", "Obstetrics"):
            reason = tr("Неонатальный или акушерский контекст не поддерживается этим этапом.", "A neonatal or maternity context is not supported at this stage.")
        else:
            reason = tr("PEWS доступен только при активной госпитализации в палату типа Paediatrics.", "PEWS is available only with an active admission to a Paediatrics ward.")
        return _review(reason, chart=chart, signals=signals)

    required = ("respiratory_rate", "respiratory_distress", "spo2", "oxygen_device",
                "heart_rate", "crt_seconds", "temperature",
                "temperature_route", "avpu", "sepsis_suspected",
                "septic_shock_suspected", "clinical_intuition", "carer_response",
                "risk_factors_confirmed", "measurement_confirmed")
    missing = [name for name in required if measurements.get(name) is None]
    if missing:
        return _review(tr("Не заполнены необходимые измерения или признаки: ", "Required measurements or signs are missing: ") + ", ".join(missing), chart=chart, signals=signals)
    if measurements["measurement_confirmed"] is not True:
        return _review(tr("Достоверность измерений не подтверждена.", "Measurements not confirmed as reliable."), chart=chart, signals=signals)
    if measurements["risk_factors_confirmed"] is not True:
        return _review(tr("Проверка дополнительных факторов риска не подтверждена.", "The additional risk factor check is not confirmed."), chart=chart, signals=signals)

    systolic = measurements.get("systolic")
    systolic_code = measurements.get("systolic_code")
    if systolic is None and systolic_code is None:
        return _review(tr("Нужно указать систолическое давление или код попытки измерения.", "Give the systolic pressure or a measurement attempt code."), chart=chart, signals=signals)
    if systolic is not None and systolic_code is not None:
        return _review(tr("Укажите либо давление, либо один код попытки измерения.", "Give either the pressure or one measurement attempt code."), chart=chart, signals=signals)
    if systolic_code not in (None, "NCO", "U0", "U4"):
        return _review(tr("Неизвестный код отсутствующего измерения давления.", "Unknown code for a missing pressure measurement."), chart=chart, signals=signals)

    for field, low, high in (("respiratory_rate", 1, 200), ("spo2", 0, 100),
                             ("heart_rate", 1, 300),
                             ("crt_seconds", 0, 30)):
        value = measurements[field]
        if type(value) is not int or not low <= value <= high:
            return _review(tr(f"Проверьте значение {field}.", f"Check the {field} value."), chart=chart, signals=signals)
    if systolic is not None and (type(systolic) is not int or not 1 <= systolic <= 300):
        return _review(tr("Проверьте значение systolic.", "Check the systolic value."), chart=chart, signals=signals)
    temperature = measurements["temperature"]
    if type(temperature) not in (int, float) or not math.isfinite(temperature) or not 25 <= temperature <= 45:
        return _review(tr("Проверьте значение температуры.", "Check the temperature value."), chart=chart, signals=signals)

    device = measurements["oxygen_device"]
    if device not in ("AIR", "OXYGEN", "HIGH_FLOW", "BIPAP", "CPAP"):
        return _review(tr("Неизвестный тип кислородной поддержки.", "Unknown oxygen support type."), chart=chart, signals=signals)
    oxygen_pct = measurements.get("oxygen_delivery_pct")
    oxygen_lpm = measurements.get("oxygen_delivery_lpm")
    oxygen_unit = measurements.get("oxygen_delivery_unit")
    if device == "AIR":
        if oxygen_pct is not None or oxygen_lpm is not None or oxygen_unit is not None:
            return _review(tr("Для воздуха без кислородной поддержки удалите дозу кислорода.", "Remove the oxygen dose for air without oxygen support."), chart=chart, signals=signals)
        oxygen_points = 0
    elif device in ("HIGH_FLOW", "BIPAP", "CPAP"):
        # The same fixed 4-point instruction is printed on all four charts.
        oxygen_points = 4
    elif oxygen_unit == "PERCENT":
        if (type(oxygen_pct) is not int or not 0 < oxygen_pct <= 100
                or oxygen_lpm is not None):
            return _review(tr("Укажите одну допустимую дозу кислорода в процентах.", "Give one allowed oxygen dose in percent."), chart=chart, signals=signals)
        if oxygen_pct >= 60:
            oxygen_points = 4
        elif oxygen_pct >= 40:
            oxygen_points = 2
        else:
            oxygen_points = 1
    elif oxygen_unit == "L_MIN":
        if (type(oxygen_lpm) not in (int, float) or not math.isfinite(oxygen_lpm)
                or oxygen_lpm <= 0 or oxygen_pct is not None):
            return _review(tr("Укажите одну допустимую дозу кислорода в л/мин.", "Give one allowed oxygen dose in L/min."), chart=chart, signals=signals)
        # Accept only values explicitly printed in the charts; do not invent
        # interpolated bands for unlisted flows.
        flow = float(oxygen_lpm)
        lpm_scores = {0.1: 1, 1.0: 1, 2.0: 1, 4.0: 2, 6.0: 2,
                      8.0: 4, 10.0: 4, 15.0: 4}
        oxygen_points = 1 if 0 < flow < 0.01 else lpm_scores.get(flow)
        if oxygen_points is None:
            return _review(tr("Такое значение л/мин не опубликовано в таблице PEWS.", "This L/min value is not published in the PEWS chart."), chart=chart, signals=signals)
    else:
        return _review(tr("Выберите единицу дозы кислорода: процент или л/мин.", "Choose the oxygen dose unit: percent or L/min."), chart=chart, signals=signals)

    distress_points = {"NONE": 0, "MILD": 1, "MODERATE": 2, "SEVERE": 4}.get(
        measurements["respiratory_distress"])
    if distress_points is None:
        return _review(tr("Неизвестная категория дыхательных усилий.", "Unknown respiratory distress category."), chart=chart, signals=signals)
    if measurements["temperature_route"] not in ("AXILLA", "TYMPANIC", "SKIN"):
        return _review(tr("Неизвестный способ измерения температуры.", "Unknown temperature route."), chart=chart, signals=signals)
    if measurements["avpu"] not in ("A", "V", "P", "U"):
        return _review(tr("Неизвестная оценка AVPU.", "Unknown AVPU assessment."), chart=chart, signals=signals)
    if any(type(measurements[key]) is not bool for key in
           ("sepsis_suspected", "septic_shock_suspected", "clinical_intuition")):
        return _review(tr("Не подтверждён ответ на клинические вопросы.", "The answer to the clinical questions is not confirmed."), chart=chart, signals=signals)
    if measurements["carer_response"] not in ("W", "S", "B", "A", "U"):
        return _review(tr("Не подтверждён ответ ребёнка или родителя/опекуна.", "The child's or parent's/carer's answer is not confirmed."), chart=chart, signals=signals)
    factors = measurements.get("risk_factors")
    if not isinstance(factors, list) or any(not isinstance(item, str) for item in factors):
        return _review(tr("Не удалось проверить факторы риска по таблице.", "Could not check the risk factors against the chart."), chart=chart, signals=signals)

    components = {
        "respiratory_rate": _points(measurements["respiratory_rate"], _RR[chart]),
        "respiratory_distress": distress_points,
        "spo2": 0 if measurements["spo2"] >= 95 else 1 if measurements["spo2"] >= 92 else 4,
        "oxygen_delivery": oxygen_points,
        "heart_rate": _points(measurements["heart_rate"], _HR[chart]),
        "systolic_blood_pressure": ({"NCO": 0, "U0": 0, "U4": 4}[systolic_code]
                                    if systolic_code is not None
                                    else _points(systolic, _SBP[chart])),
        "capillary_refill": 2 if measurements["crt_seconds"] >= 3 else 0,
    }
    score = sum(components.values())

    band = ("LOW" if 1 <= score <= 4 else "MEDIUM" if 5 <= score <= 8 else
            "HIGH" if 9 <= score <= 12 else "EMERGENCY" if score >= 13 else None)
    info = AGE_CHARTS[chart]
    return {
        "status": "CLASSIFIED", "score": score, "component_scores": components,
        "signals": signals, "reason": tr("Учебный PEWS для стационарной общей детской палаты. "
        "Сигналы таблицы отображаются независимо от суммы; оценка не является диагнозом "
        "и не создаёт экстренное оповещение.",
        "Training PEWS for a general paediatric inpatient ward. "
        "Chart signals are shown whatever the total; the assessment is not a diagnosis "
        "and does not create an emergency alert."), "chart_key": chart,
        "chart_name": _chart_label(info), "source_url": info["url"],
        "risk_band": band, "policy_version": VERSION,
    }
