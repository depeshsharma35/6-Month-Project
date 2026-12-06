#!/usr/bin/env python3
"""Generate a deterministic, synthetic retail demand panel for DemandIQ demos.

This is simulated data, not historical records from a real retailer. Sales are
constructed from known calendar, price, promotion, store and item effects.
"""
from __future__ import annotations

import csv
import math
import random
from datetime import date, timedelta
from pathlib import Path

SEED = 20261203
START = date(2019, 1, 1)
DAYS = 1000
STORES = 10
ITEMS = 10
OUTPUT = Path(__file__).with_name("StoreDemand_100k.csv")

# Illustrative holidays only; this fixed list is not an authoritative holiday calendar.
HOLIDAYS = {
    (1, 1), (2, 14), (5, 1), (7, 4), (10, 31), (11, 27), (12, 24), (12, 25), (12, 31),
}
FIELDS = [
    "date", "store", "item", "sales", "promo", "holiday", "price",
    "competitor_price", "temperature_c", "day_of_week", "month", "year",
]


def main() -> None:
    rng = random.Random(SEED)
    store_factor = {store: rng.uniform(0.72, 1.34) for store in range(1, STORES + 1)}
    item_factor = {item: rng.uniform(0.55, 1.62) for item in range(1, ITEMS + 1)}
    item_base_price = {item: rng.uniform(4.0, 48.0) for item in range(1, ITEMS + 1)}
    store_price_factor = {store: rng.uniform(0.93, 1.08) for store in range(1, STORES + 1)}
    rows_written = 0

    with OUTPUT.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        for day_index in range(DAYS):
            current = START + timedelta(days=day_index)
            dow = current.weekday()  # Monday = 0
            month = current.month
            year = current.year
            seasonal = 1.0 + 0.16 * math.sin(2 * math.pi * (day_index - 35) / 365.25)
            weekend = 1.12 if dow >= 5 else 1.0
            holiday = int((month, current.day) in HOLIDAYS)
            # A smooth northern-hemisphere seasonal temperature, with reproducible noise.
            temperature = 13.0 + 11.0 * math.sin(2 * math.pi * (day_index - 100) / 365.25) + rng.gauss(0, 3.2)

            for store in range(1, STORES + 1):
                for item in range(1, ITEMS + 1):
                    promo = int(rng.random() < (0.12 + (0.05 if month in (11, 12) else 0.0)))
                    base_price = item_base_price[item] * store_price_factor[store]
                    price = base_price * (0.90 if promo else 1.0) * rng.uniform(0.985, 1.015)
                    competitor_price = base_price * rng.uniform(0.91, 1.11)
                    # Price elasticity is modest; promotions have an additional uplift.
                    price_effect = (price / base_price) ** -0.75
                    promo_effect = 1.22 if promo else 1.0
                    holiday_effect = 1.30 if holiday else 1.0
                    weekly_effect = 1.10 if dow in (4, 5) else (0.91 if dow == 0 else 1.0)
                    competitor_effect = (competitor_price / base_price) ** 0.12
                    expected = (
                        28.0 * store_factor[store] * item_factor[item] * seasonal * weekend
                        * weekly_effect * promo_effect * holiday_effect * price_effect * competitor_effect
                    )
                    # Multiplicative noise plus rare demand pulses yields realistic count variation.
                    pulse = 1.0 + rng.uniform(0.45, 1.15) if rng.random() < 0.008 else 1.0
                    sales = max(0, int(round(expected * math.exp(rng.gauss(-0.025, 0.27)) * pulse)))
                    writer.writerow({
                        "date": current.isoformat(),
                        "store": f"{store:02d}",
                        "item": f"{item:02d}",
                        "sales": sales,
                        "promo": promo,
                        "holiday": holiday,
                        "price": f"{price:.2f}",
                        "competitor_price": f"{competitor_price:.2f}",
                        "temperature_c": f"{temperature:.1f}",
                        "day_of_week": dow,
                        "month": month,
                        "year": year,
                    })
                    rows_written += 1

    if rows_written != 100_000:
        raise RuntimeError(f"Expected exactly 100,000 rows; wrote {rows_written}")
    print(f"Wrote {rows_written:,} synthetic sales rows to {OUTPUT}")


if __name__ == "__main__":
    main()
