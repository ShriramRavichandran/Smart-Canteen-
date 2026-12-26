from contextlib import asynccontextmanager, contextmanager
from datetime import date
from decimal import Decimal
import os
from pathlib import Path
from typing import Iterator
from urllib.parse import unquote, urlsplit

import pg8000.dbapi
from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field


ROOT = Path(__file__).resolve().parents[1]
STATIC_DIR = Path(__file__).resolve().parent / "static"

TABLES = (
    """
    CREATE TABLE IF NOT EXISTS menu_items (
        id BIGSERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS sales (
        id BIGSERIAL PRIMARY KEY,
        sold_on DATE NOT NULL DEFAULT CURRENT_DATE,
        total NUMERIC(12, 2) NOT NULL CHECK (total >= 0),
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS sale_items (
        id BIGSERIAL PRIMARY KEY,
        sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
        item_name TEXT NOT NULL,
        quantity NUMERIC(10, 2) NOT NULL CHECK (quantity > 0),
        unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
        line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0)
    )
    """,
    """
    CREATE TABLE IF NOT EXISTS expenses (
        id BIGSERIAL PRIMARY KEY,
        spent_on DATE NOT NULL DEFAULT CURRENT_DATE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
        note TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    """,
    "CREATE INDEX IF NOT EXISTS sales_sold_on_idx ON sales (sold_on)",
    "CREATE INDEX IF NOT EXISTS expenses_spent_on_idx ON expenses (spent_on)",
)


def database_url() -> str:
    value = os.environ.get("DATABASE_URL")
    if not value:
        raise RuntimeError(
            "DATABASE_URL is not set. Set it to your local PostgreSQL connection string."
        )
    return value


@contextmanager
def connection() -> Iterator["DatabaseConnection"]:
    parsed = urlsplit(database_url())
    if parsed.scheme not in ("postgres", "postgresql") or not parsed.hostname or not parsed.path.strip("/"):
        raise RuntimeError("DATABASE_URL must be a PostgreSQL URL with a host and database name.")
    raw_connection = pg8000.dbapi.connect(
        host=parsed.hostname,
        port=parsed.port or 5432,
        database=unquote(parsed.path.lstrip("/")),
        user=unquote(parsed.username or ""),
        password=unquote(parsed.password or ""),
    )
    conn = DatabaseConnection(raw_connection)
    try:
        yield conn
        raw_connection.commit()
    except Exception:
        raw_connection.rollback()
        raise
    finally:
        raw_connection.close()


class DatabaseConnection:
    def __init__(self, raw_connection):
        self.raw_connection = raw_connection

    def execute(self, statement: str, params: tuple = ()):
        cursor = self.raw_connection.cursor()
        cursor.execute(statement, params)
        return cursor


def initialize_database() -> None:
    with connection() as conn:
        for statement in TABLES:
            conn.execute(statement)


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(title="Smart Canteen Local", lifespan=lifespan)


class MenuItemInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="", max_length=80)
    price: Decimal = Field(ge=0, max_digits=12, decimal_places=2)


class SaleLineInput(BaseModel):
    item_id: int = Field(gt=0)
    quantity: Decimal = Field(gt=0, max_digits=10, decimal_places=2)


class SaleInput(BaseModel):
    sold_on: date
    note: str = Field(default="", max_length=500)
    items: list[SaleLineInput] = Field(min_length=1)


class ExpenseInput(BaseModel):
    spent_on: date
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="", max_length=80)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    note: str = Field(default="", max_length=500)


@app.get("/api/menu")
def get_menu(include_inactive: bool = False):
    with connection() as conn:
        rows = conn.execute(
            """
            SELECT id, name, category, price, active
            FROM menu_items
            WHERE active OR %s
            ORDER BY name
            """,
            (include_inactive,),
        ).fetchall()
    return [
        {
            "id": row[0],
            "name": row[1],
            "category": row[2],
            "price": row[3],
            "active": row[4],
        }
        for row in rows
    ]


@app.post("/api/menu", status_code=201)
def create_menu_item(item: MenuItemInput):
    name = item.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Item name cannot be blank.")
    with connection() as conn:
        row = conn.execute(
            """
            INSERT INTO menu_items (name, category, price)
            VALUES (%s, %s, %s)
            RETURNING id, name, category, price, active
            """,
            (name, item.category.strip(), item.price),
        ).fetchone()
    return {
        "id": row[0],
        "name": row[1],
        "category": row[2],
        "price": row[3],
        "active": row[4],
    }


@app.put("/api/menu/{item_id}")
def update_menu_item(item_id: int, item: MenuItemInput):
    name = item.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Item name cannot be blank.")
    with connection() as conn:
        row = conn.execute(
            """
            UPDATE menu_items
            SET name = %s, category = %s, price = %s
            WHERE id = %s
            RETURNING id, name, category, price, active
            """,
            (name, item.category.strip(), item.price, item_id),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Menu item not found.")
    return {
        "id": row[0],
        "name": row[1],
        "category": row[2],
        "price": row[3],
        "active": row[4],
    }


@app.post("/api/menu/{item_id}/archive")
def archive_menu_item(item_id: int):
    with connection() as conn:
        row = conn.execute(
            """
            UPDATE menu_items SET active = FALSE
            WHERE id = %s AND active = TRUE
            RETURNING id
            """,
            (item_id,),
        ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="Active menu item not found.")
    return {"id": row[0], "active": False}


@app.get("/api/sales")
def get_sales(on: date | None = None):
    with connection() as conn:
        if on is None:
            rows = conn.execute(
                """
                SELECT id, sold_on, total, note
                FROM sales ORDER BY sold_on DESC, id DESC
                LIMIT 200
                """
            ).fetchall()
        else:
            rows = conn.execute(
                """
                SELECT id, sold_on, total, note
                FROM sales WHERE sold_on = %s
                ORDER BY sold_on DESC, id DESC
                LIMIT 200
                """,
                (on,),
            ).fetchall()
    return [
        {"id": row[0], "sold_on": row[1], "total": row[2], "note": row[3]}
        for row in rows
    ]


@app.post("/api/sales", status_code=201)
def create_sale(sale: SaleInput):
    with connection() as conn:
        item_rows = []
        total = Decimal("0.00")
        for line in sale.items:
            item = conn.execute(
                "SELECT name, price FROM menu_items WHERE id = %s AND active = TRUE",
                (line.item_id,),
            ).fetchone()
            if item is None:
                raise HTTPException(
                    status_code=422,
                    detail=f"Menu item {line.item_id} is missing or archived.",
                )
            line_total = (item[1] * line.quantity).quantize(Decimal("0.01"))
            total += line_total
            item_rows.append((item[0], line.quantity, item[1], line_total))

        sale_row = conn.execute(
            """
            INSERT INTO sales (sold_on, total, note)
            VALUES (%s, %s, %s)
            RETURNING id, sold_on, total, note
            """,
            (sale.sold_on, total, sale.note.strip()),
        ).fetchone()
        for item_name, quantity, unit_price, line_total in item_rows:
            conn.execute(
                """
                INSERT INTO sale_items (sale_id, item_name, quantity, unit_price, line_total)
                VALUES (%s, %s, %s, %s, %s)
                """,
                (sale_row[0], item_name, quantity, unit_price, line_total),
            )
    return {
        "id": sale_row[0],
        "sold_on": sale_row[1],
        "total": sale_row[2],
        "note": sale_row[3],
        "items": [
            {
                "name": name,
                "quantity": quantity,
                "unit_price": price,
                "line_total": line_total,
            }
            for name, quantity, price, line_total in item_rows
        ],
    }


@app.get("/api/sales/{sale_id}")
def get_sale(sale_id: int):
    with connection() as conn:
        sale = conn.execute(
            "SELECT id, sold_on, total, note FROM sales WHERE id = %s",
            (sale_id,),
        ).fetchone()
        if sale is None:
            raise HTTPException(status_code=404, detail="Sale not found.")
        items = conn.execute(
            """
            SELECT item_name, quantity, unit_price, line_total
            FROM sale_items WHERE sale_id = %s ORDER BY id
            """,
            (sale_id,),
        ).fetchall()
    return {
        "id": sale[0],
        "sold_on": sale[1],
        "total": sale[2],
        "note": sale[3],
        "items": [
            {
                "name": row[0],
                "quantity": row[1],
                "unit_price": row[2],
                "line_total": row[3],
            }
            for row in items
        ],
    }


@app.get("/api/expenses")
def get_expenses(start: date, end: date):
    if end < start:
        raise HTTPException(status_code=422, detail="End date must be on or after start date.")
    with connection() as conn:
        rows = conn.execute(
            """
            SELECT id, spent_on, name, category, amount, note
            FROM expenses WHERE spent_on BETWEEN %s AND %s
            ORDER BY spent_on DESC, id DESC
            LIMIT 500
            """,
            (start, end),
        ).fetchall()
    return [
        {
            "id": row[0],
            "spent_on": row[1],
            "name": row[2],
            "category": row[3],
            "amount": row[4],
            "note": row[5],
        }
        for row in rows
    ]


@app.post("/api/expenses", status_code=201)
def create_expense(expense: ExpenseInput):
    name = expense.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Expense name cannot be blank.")
    with connection() as conn:
        row = conn.execute(
            """
            INSERT INTO expenses (spent_on, name, category, amount, note)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, spent_on, name, category, amount, note
            """,
            (
                expense.spent_on,
                name,
                expense.category.strip(),
                expense.amount,
                expense.note.strip(),
            ),
        ).fetchone()
    return {
        "id": row[0],
        "spent_on": row[1],
        "name": row[2],
        "category": row[3],
        "amount": row[4],
        "note": row[5],
    }


@app.get("/api/summary")
def get_summary(start: date = Query(), end: date = Query()):
    if end < start:
        raise HTTPException(status_code=422, detail="End date must be on or after start date.")
    with connection() as conn:
        totals = conn.execute(
            """
            SELECT
                COALESCE((SELECT SUM(total) FROM sales WHERE sold_on BETWEEN %s AND %s), 0),
                COALESCE((SELECT SUM(amount) FROM expenses WHERE spent_on BETWEEN %s AND %s), 0),
                (SELECT COUNT(*) FROM sales WHERE sold_on BETWEEN %s AND %s),
                (SELECT COUNT(*) FROM expenses WHERE spent_on BETWEEN %s AND %s)
            """,
            (start, end, start, end, start, end, start, end),
        ).fetchone()
        sales = conn.execute(
            """
            SELECT sold_on, SUM(total), COUNT(*)
            FROM sales WHERE sold_on BETWEEN %s AND %s
            GROUP BY sold_on ORDER BY sold_on
            """,
            (start, end),
        ).fetchall()
    return {
        "start": start,
        "end": end,
        "revenue": totals[0],
        "expenses": totals[1],
        "after_expenses": totals[0] - totals[1],
        "sale_count": totals[2],
        "expense_count": totals[3],
        "daily_sales": [
            {"date": row[0], "revenue": row[1], "sale_count": row[2]}
            for row in sales
        ],
    }


app.mount("/icons", StaticFiles(directory=ROOT / "public"), name="icons")
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
