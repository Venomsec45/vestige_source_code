# Vestige Gallery — Backend

FastAPI backend for Vestige Gallery: user signup/login (sessions via JWT cookie + MySQL),
a contact form, login rate-limiting via Redis, and optional Prometheus metrics.

## 1. Prerequisites

Install these tools first:

| Tool | Why | macOS (Homebrew) |
|---|---|---|
| Python 3.10+ | runs the app | `brew install python` |
| MySQL Server | stores users/contacts | `brew install mysql` |
| Redis | login rate-limiting | `brew install redis` |
| Git | clone/version the repo | `brew install git` |

Check versions:
```bash
python3 --version
mysql --version
redis-server --version
```

## 2. Get the code and install Python dependencies

```bash
cd vestige_gallery

# Create and activate a virtual environment (keeps these packages out of your system Python)
python3 -m venv venv
source venv/bin/activate        # on Windows: venv\Scripts\activate

# Install the project's dependencies
pip install -r requirements.txt
```

`requirements.txt` installs: `fastapi[standard]` (FastAPI + the `fastapi` CLI + Uvicorn),
`mysql-connector-python`, `redis`, `PyJWT`, `bcrypt`, `python-multipart` (form parsing),
`prometheus_client` (optional metrics).

## 3. Configure and start MySQL

Start the server:
```bash
brew services start mysql
```

Log in as root and create the database and tables the app expects
(there's no schema file in the repo yet, so run this once):

```bash
mysql -u root -p
```
```sql
CREATE DATABASE vestige_db;
USE vestige_db;

CREATE TABLE users (
    artist_id      INT AUTO_INCREMENT PRIMARY KEY,
    tenant_id      INT NOT NULL,
    first_name     VARCHAR(8)  NOT NULL,
    last_name      VARCHAR(8)  NOT NULL,
    email          VARCHAR(255) NOT NULL UNIQUE,
    password       VARCHAR(255) NOT NULL,
    age            INT NOT NULL,
    country        VARCHAR(100) NOT NULL,
    reference_id   VARCHAR(15) NOT NULL,
    token_version  INT NOT NULL DEFAULT 0,
    session_id     VARCHAR(500),
    expires_at     DATETIME
);

CREATE TABLE contacts (
    id              INT AUTO_INCREMENT PRIMARY KEY,
    first_name      VARCHAR(100) NOT NULL,
    last_name       VARCHAR(100) NOT NULL,
    email           VARCHAR(255) NOT NULL,
    contact_number  VARCHAR(15) NOT NULL
);
```

Point the app at your database by editing `database/db_connection.py`:
```python
def connect_to_db():
    return mysql.connector.connect(
        host="127.0.0.1",
        user="root",
        password="<your MySQL password>",
        database="vestige_db"
    )
```
(There's a helper that regenerates this file instead of hand-editing it:
`python3 database/db_script_creator.py --host 127.0.0.1 --user root --password <your password> --database vestige_db`.)

> ⚠️ **Security note:** `database/db_connection.py` currently has a password committed in
> plain text in git. Treat that as already exposed — change the MySQL password before
> going any further than local development, and consider moving credentials to `.env`
> (loaded with `os.environ`) instead of hardcoding them, then `git rm --cached` the file.

## 4. Configure and start Redis

```bash
brew services start redis
redis-cli ping        # should print PONG
```

`database/redis_connection.py` already points at `127.0.0.1:6379`, which matches Redis's
default — no changes needed unless your Redis runs elsewhere. To regenerate it:
```bash
python3 database/redis_script_creator.py --host 127.0.0.1 --port 6379 --auto_decode yes
```

If Redis is down, logins still work — rate-limiting just stops being enforced (see
`login_is_locked` in `vestige_api.py`).

## 5. Environment variables

Optional — the app runs without them:

- `JWT_SECRET` — secret used to sign session cookies. If unset, a random one is generated
  **on every restart**, which logs everyone out each time you restart the server. Set a
  fixed value for anything beyond a quick local test:
  ```bash
  export JWT_SECRET="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
  ```
- `OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL` —
  already set in `.env`, reserved for OpenTelemetry tracing; not read by the app yet.

## 6. Run the backend

With MySQL and Redis both running:
```bash
fastapi dev vestige_api.py
```
This starts the app with auto-reload at `http://127.0.0.1:8000`.

For a production-style run (no reload):
```bash
fastapi run vestige_api.py
# or: uvicorn vestige_api:app --host 0.0.0.0 --port 8000
```

Visit `http://127.0.0.1:8000/home` to confirm it's up. `/metrics` shows Prometheus
counters if `prometheus_client` is installed.

## Troubleshooting

- **`mysql.connector.errors.ProgrammingError: Access denied`** — the password in
  `database/db_connection.py` doesn't match your MySQL root password.
- **`redis.exceptions.ConnectionError`** — Redis isn't running; `brew services start redis`.
- **Logged out after every restart** — set `JWT_SECRET` (see Section 5).
