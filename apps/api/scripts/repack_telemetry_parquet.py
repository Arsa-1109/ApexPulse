"""
Idempotent utility to repack apps/api/data/telemetry_cache.parquet sorted by
(year, grand_prix, driver, Distance) with row_group_size=10000 and zstd
compression + column statistics for fast PyArrow predicate pushdown.
"""

from __future__ import annotations

from pathlib import Path
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

API_ROOT = Path(__file__).resolve().parents[1]
TELEMETRY_CACHE_PATH = API_ROOT / "data" / "telemetry_cache.parquet"


def repack_telemetry_parquet(
    path: Path = TELEMETRY_CACHE_PATH,
    row_group_size: int = 10000,
) -> dict:
    if not path.exists():
        raise FileNotFoundError(f"Telemetry parquet not found: {path}")

    import gc

    df = pd.read_parquet(path, memory_map=False)
    before_rows = len(df)
    sort_cols = [c for c in ("year", "grand_prix", "driver", "Distance") if c in df.columns]
    df_sorted = df.sort_values(sort_cols, kind="mergesort").reset_index(drop=True)
    del df

    table = pa.Table.from_pandas(df_sorted, preserve_index=False)
    del df_sorted
    tmp_path = path.with_suffix(".parquet.tmp")
    pq.write_table(
        table,
        tmp_path,
        row_group_size=row_group_size,
        compression="zstd",
        write_statistics=True,
    )
    del table
    gc.collect()

    check = pq.ParquetFile(tmp_path)
    after_rows = check.metadata.num_rows
    num_row_groups = check.num_row_groups
    del check
    gc.collect()
    if after_rows != before_rows:
        tmp_path.unlink(missing_ok=True)
        raise RuntimeError(f"Row count mismatch after repack: {after_rows} != {before_rows}")

    tmp_path.replace(path)
    size_bytes = path.stat().st_size
    return {
        "path": str(path),
        "rows": after_rows,
        "num_row_groups": num_row_groups,
        "size_bytes": size_bytes,
    }


if __name__ == "__main__":
    result = repack_telemetry_parquet()
    print(result)
