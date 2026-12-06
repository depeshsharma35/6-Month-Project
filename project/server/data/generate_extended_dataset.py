#!/usr/bin/env python3
"""Generate 100k synthetic 2014-2018 records and merge with the 2019-2021 base.

The original StoreDemand_100k.csv is read-only input and is not modified.
"""
from __future__ import annotations
import csv
import math
import random
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent
BASE = ROOT / "StoreDemand_100k.csv"
EARLY = ROOT / "StoreDemand_2014_2018_100k.csv"
COMBINED = ROOT / "StoreDemand_200k_2014_2021.csv"
SEED = 20261203
START = date(2014, 1, 1)
END = date(2018, 12, 31)
DAYS = (END - START).days + 1
OBSERVATION_DAYS = 1000
STORES = range(1, 11)
ITEMS = range(1, 11)
FIELDS = ["date", "store", "item", "sales", "promo", "holiday", "price", "competitor_price", "temperature_c", "day_of_week", "month", "year"]
HOLIDAYS = {(1, 1), (2, 14), (5, 1), (7, 4), (10, 31), (11, 27), (12, 24), (12, 25), (12, 31)}


def generate_early_rows():
    rng = random.Random(SEED)
    store_factor = {store: rng.uniform(0.72, 1.34) for store in STORES}
    item_factor = {item: rng.uniform(0.55, 1.62) for item in ITEMS}
    item_price = {item: rng.uniform(4.0, 48.0) for item in ITEMS}
    store_price = {store: rng.uniform(0.93, 1.08) for store in STORES}
    # 1,000 regularly spaced observation dates span the full five-year interval.
    offsets = [round(i * (DAYS - 1) / (OBSERVATION_DAYS - 1)) for i in range(OBSERVATION_DAYS)]
    if len(set(offsets)) != OBSERVATION_DAYS:
        raise RuntimeError("Observation-date schedule is not unique")
    with EARLY.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS)
        writer.writeheader()
        count = 0
        for day_index in offsets:
            current = START + timedelta(days=day_index)
            dow, month, year = current.weekday(), current.month, current.year
            seasonal = 1 + 0.16 * math.sin(2 * math.pi * (day_index - 35) / 365.25)
            weekend = 1.12 if dow >= 5 else 1.0
            holiday = int((month, current.day) in HOLIDAYS)
            temperature = 13 + 11 * math.sin(2 * math.pi * (day_index - 100) / 365.25) + rng.gauss(0, 3.2)
            for store in STORES:
                for item in ITEMS:
                    promo = int(rng.random() < (0.12 + (0.05 if month in (11, 12) else 0)))
                    base_price = item_price[item] * store_price[store]
                    price = base_price * (0.90 if promo else 1.0) * rng.uniform(0.985, 1.015)
                    competitor_price = base_price * rng.uniform(0.91, 1.11)
                    expected = (28 * store_factor[store] * item_factor[item] * seasonal * weekend
                                * (1.10 if dow in (4, 5) else (0.91 if dow == 0 else 1.0))
                                * (1.22 if promo else 1.0) * (1.30 if holiday else 1.0)
                                * (price / base_price) ** -0.75 * (competitor_price / base_price) ** 0.12)
                    pulse = 1 + rng.uniform(0.45, 1.15) if rng.random() < 0.008 else 1
                    sales = max(0, int(round(expected * math.exp(rng.gauss(-0.025, 0.27)) * pulse)))
                    writer.writerow({"date": current.isoformat(), "store": f"{store:02d}", "item": f"{item:02d}",
                                     "sales": sales, "promo": promo, "holiday": holiday,
                                     "price": f"{price:.2f}", "competitor_price": f"{competitor_price:.2f}",
                                     "temperature_c": f"{temperature:.1f}", "day_of_week": dow,
                                     "month": month, "year": year})
                    count += 1
    if count != 100_000:
        raise RuntimeError(f"Expected 100,000 earlier rows, wrote {count}")


def merge_files():
    with BASE.open(newline="", encoding="utf-8-sig") as base_stream:
        base_reader = csv.DictReader(base_stream)
        if base_reader.fieldnames != FIELDS:
            raise ValueError(f"Existing base columns changed: {base_reader.fieldnames}")
        base_rows = list(base_reader)
    if len(base_rows) != 100_000:
        raise ValueError(f"Expected 100,000 unchanged base rows, found {len(base_rows)}")
    with EARLY.open(newline="", encoding="utf-8") as early_stream:
        early_rows = list(csv.DictReader(early_stream))
    with COMBINED.open("w", newline="", encoding="utf-8") as output_stream:
        writer = csv.DictWriter(output_stream, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(early_rows)
        writer.writerows(base_rows)
    print(f"Earlier extension: {len(early_rows):,} rows -> {EARLY}")
    print(f"Combined dataset: {len(early_rows) + len(base_rows):,} rows -> {COMBINED}")


if __name__ == "__main__":
    generate_early_rows()
    merge_files()
