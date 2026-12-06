# DemandIQ sample demand datasets

`StoreDemand_100k.csv` is the original, unchanged synthetic dataset for 2019-01-01 through 2021-09-26. `StoreDemand_2014_2018_100k.csv` is a second synthetic extension with exactly 100,000 unique store-item-date records spanning 2014-01-01 through 2018-12-31. `StoreDemand_200k_2014_2021.csv` combines both files for 200,000 total rows. All have the same 12 columns and are compatible with the DemandIQ uploader.

**Sampling note:** the earlier 2014-2018 extension has 1,000 evenly spaced observation dates across the five-year interval, with all 100 store-item combinations on each selected date. It is not a complete daily panel; the intervening calendar days have no records. Preserve that caveat when treating missing dates, making daily forecasts, or comparing monthly totals. The existing 2019-2021 file is unchanged.

All records are simulated demonstrations, not actual StoreDemand.csv data or historical sales from a retailer. Sales incorporate illustrative store/item demand levels, smooth annual seasonality, weekday/weekend variation, simulated promotion and holiday-date uplifts, price response, random variation, and rare demand pulses. The fixed holiday list is illustrative, not an authoritative calendar. Weather is simulated seasonal temperature. Current stock, purchase orders, and supplier data are not represented.

| Column | Type | Meaning |
|---|---|---|
| `date` | ISO date | Observation date |
| `store` | string ID | Store identifier, `01`–`10` |
| `item` | string ID | Product identifier, `01`–`10` |
| `sales` | integer | Simulated units sold; DemandIQ target column |
| `promo` | 0/1 | Simulated promotion flag |
| `holiday` | 0/1 | Illustrative fixed holiday-date flag |
| `price` | decimal | Simulated selling price |
| `competitor_price` | decimal | Simulated competitor reference price |
| `temperature_c` | decimal | Simulated temperature in Celsius |
| `day_of_week` | integer | Monday `0` through Sunday `6` |
| `month` | integer | Calendar month, `1`–`12` |
| `year` | integer | Calendar year |

Run `python3 data/generate_dataset.py` to reproduce the 2019-2021 base file. Run `python3 data/generate_extended_dataset.py` to reproduce the 2014-2018 extension and combined output. Both generators use fixed seeds. These files are suitable for UI demonstrations and pipeline experiments; do not present results computed from them as evidence of real business performance.
