"""Create the build seed from the supplied CSV dataset, not a working database."""
import os
from pathlib import Path
import tempfile

if __name__ == "__main__":
    target = Path(__file__).with_name("warehouse_v2.db")
    if target.exists():
        raise SystemExit("Seed database already exists. Move it to a safe backup before building.")
    with tempfile.TemporaryDirectory() as folder:
        seed = Path(folder) / "seed.db"
        os.environ["WAREHOUSE_DB"] = str(seed)
        os.environ["WAREHOUSE_OPERATOR_TOKEN"] = "build-seed-only"
        import main
        import shutil
        shutil.copyfile(seed, target)
