# Third party libraries
from pydantic import BaseModel, Field, EmailStr, field_validator
from fastapi import FastAPI, Form, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.responses import HTMLResponse, Response, RedirectResponse
from fastapi.templating import Jinja2Templates
from fastapi.staticfiles import StaticFiles
from datetime import datetime as dt, timedelta, timezone
from typing import Annotated
try:
    from prometheus_client import Counter, generate_latest
    METRICS_AVAILABLE = True
except ImportError:
    METRICS_AVAILABLE = False  # Metrics are optional, the app still runs
import mysql.connector
import jwt
import bcrypt
import redis

# Libraries from a module
from database.db_connection import connect_to_db
from database.redis_connection import redis_db

# Standard libraries
from pathlib import Path
from contextlib import contextmanager
import re
import secrets
import string
import os

# Resolve paths relative to this file so the app works no matter which
# directory the server is started from
BASE_DIR = Path(__file__).resolve().parent

# Cookies
SESSION_COOKIE = "session_id"
SESSION_LIFETIME = timedelta(days=1)

# JWT Tokens
JWT_SECRET = os.environ.get("JWT_SECRET") if os.environ.get("JWT_SECRET") else secrets.token_hex(30)
JWT_ALGORITHM = "HS256" # Commonly used JWT algorithm

# Used for storing metrics or user data
class NoMetrics:
    # Stand-in used when prometheus_client is not installed
    def inc(self, *args, **kwargs) -> None:
        pass

if METRICS_AVAILABLE:
    requests_data = Counter(
        "fastapi_requests_total",
        "Total number of requests"
    )
else:
    requests_data = NoMetrics()

# Stores the html pages
templates = Jinja2Templates(directory=BASE_DIR / "html_pages")
templates_2 = Jinja2Templates(directory=BASE_DIR / "html_pages" / "user_pages")

# For initiating an api
app = FastAPI()

# For fetching pictures and css design
app.mount("/css_design", StaticFiles(directory=BASE_DIR / "css_design"), name="css")
app.mount("/html_pages/pictures", StaticFiles(directory=BASE_DIR / "html_pages" / "pictures"), name="picture")
app.mount("/html_pages/javascript", StaticFiles(directory=BASE_DIR / "html_pages" / "javascript"), name="javascript")


# The structure of the data for the signup page
class User(BaseModel):
    first_name: Annotated[str, Field(min_length=3, max_length=8)]
    last_name: Annotated[str, Field(min_length=3, max_length=8)]
    email: EmailStr
    password: Annotated[str, Field(min_length=8)]
    age: Annotated[int, Field(ge=18, le=90)]
    country: str

    # Same rules as PASSWORD_RULES in html_pages/javascript/log_in.js.
    # The browser check can be skipped, so the server must check again.
    @field_validator("password")
    @classmethod
    def password_is_strong(cls, value: str) -> str:
        if not re.search(r"[a-z]", value):
            raise ValueError("add a lowercase letter (a-z)")
        if not re.search(r"[A-Z]", value):
            raise ValueError("add an uppercase letter (A-Z)")
        if not re.search(r"[0-9]", value):
            raise ValueError("add a number (0-9)")
        if not re.search(r"[^A-Za-z0-9\s]", value):
            raise ValueError("add a special character (!@#$)")
        # bcrypt only reads the first 72 bytes and newer versions raise an error
        if len(value.encode()) > 72:
            raise ValueError("use at most 72 characters")
        return value


class Contact(BaseModel):
    first_name: Annotated[str, Field(min_length=3)]
    last_name: Annotated[str, Field(min_length=3)]
    email: EmailStr
    # A string, not an int: an int drops the leading zero of numbers like 09171234567
    contact_number: Annotated[str, Field(pattern=r"^[0-9]{10,15}$")]

def create_jwt_token(artist_id: int, token_version: int) -> str:
    now = dt.now(timezone.utc)
    payload = {
        "sub": str(artist_id),
        "ver": token_version,
        "iat": now,
        "exp": now + timedelta(minutes=20)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def get_current_user(request: Request) -> dict | None:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        return None

    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])

    except jwt.InvalidTokenError:
        return None

    db = connect_to_db()
    cursor = db.cursor(dictionary=True)
    try:
        cursor.execute("SELECT artist_id, first_name, reference_id, token_version FROM users WHERE artist_id = %s", (int(payload["sub"]), ))
        user = cursor.fetchone()

    finally:
        cursor.close()
        db.close()

    if user is None or user["token_version"] != payload.get("ver"):
        return None
    return user



def expiration_date() -> str:
    future_day = dt.now(timezone.utc) + SESSION_LIFETIME
    return future_day.strftime("%Y-%m-%d %H:%M:%S")


def generate_reference_id(length: int = 15) -> str:
    # secrets (not random) so IDs can't be predicted
    alphabet = string.ascii_letters + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(length))


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        path="/",
        samesite="lax",
        httponly=True,  # JavaScript can't read the session cookie
        max_age=int(SESSION_LIFETIME.total_seconds()),
        # Set secure=True once the site is served over HTTPS
    )

def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()

def verify_password(password: str, hashed_password: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode(), hashed_password.encode())
    except ValueError:  # e.g. a password longer than bcrypt's 72-byte limit
        return False

# Checked against when the email doesn't exist, so a wrong email takes as long
# as a wrong password and attackers can't tell which emails are registered
DUMMY_PASSWORD_HASH = hash_password(secrets.token_hex(16))

# Database connection
@contextmanager
def db_cursor(dictionary=False):
    db = connect_to_db() # Connects to the MySQL database
    cursor = db.cursor(dictionary=dictionary) # Sets the dictionary to False
    try: 
        yield cursor # One at a time
        db.commit() # Automatically saves user information in the database

    except Exception:
        db.rollback() # Undo changes
        raise

    finally: # Whether the connection was successful or not successful
        cursor.close() # Stops querying session
        db.close() # Stops database session


# Without this, a form that fails validation (e.g. a weak password) shows the
# user a raw JSON error. This re-shows the form page with a readable message.
FORM_PAGES = {"/signup/v1": "sign_up.html", "/contact/v1": "contact.html"}

@app.exception_handler(RequestValidationError)
async def form_validation_error(request: Request, exc: RequestValidationError):
    page = FORM_PAGES.get(request.url.path)
    if page is None:
        return await request_validation_exception_handler(request, exc)

    first_error = exc.errors()[0]
    field = str(first_error["loc"][-1]).replace("_", " ").capitalize()
    reason = first_error["msg"].removeprefix("Value error, ")
    return templates.TemplateResponse(
        request=request,
        name=page,
        context={"error": f"{field}: {reason}"},
        status_code=422
    )


# Collects user metrics then stores them then sends to the grafana client
# Optional to install grafana client but recommended
if METRICS_AVAILABLE:
    @app.get("/metrics")
    def metrics():
        return Response(
            generate_latest(),
            media_type="text/plain"
        )


@app.get("/")
def redirection(request: Request):
    if get_current_user(request):
        return RedirectResponse(url="/user_home", status_code=303)
    
    return RedirectResponse(url="/home", status_code=303)

    


# Plain "def" (not "async def") for routes that use the blocking MySQL
# driver, so FastAPI runs them in a thread pool instead of freezing the server
@app.get("/user_home", response_class=HTMLResponse)
def user_homepage(request: Request):
    user = get_current_user(request)
    if not user:
        # 303, not 301: browsers remember a 301 forever and would skip this
        # page even after the user logs in
        return RedirectResponse(url="/home", status_code=303)

    return templates_2.TemplateResponse(
        request=request,
        name="home.html",
        context={"first_name": user["first_name"], "hash_num": user["reference_id"]}
    )

# Homepage
@app.get("/home", response_class=HTMLResponse)
async def home(request: Request):
    requests_data.inc()
    return templates.TemplateResponse(request=request, name="homepage.html")

# Homepage when session cookie needs to be removed
@app.post("/home", response_class=HTMLResponse)
def logout(request: Request):
    user = get_current_user(request)
    with db_cursor() as cursor:
        if user:
            cursor.execute("UPDATE users SET token_version = token_version + 1 WHERE artist_id = %s", (user["artist_id"], ))

    webpage = templates.TemplateResponse(request=request, name="homepage.html")
    webpage.delete_cookie(key=SESSION_COOKIE, path="/", samesite="lax")
    return webpage



# About
@app.get("/about", response_class=HTMLResponse)
async def about(request: Request):
    requests_data.inc()
    return templates.TemplateResponse(request=request, name="about.html")


# Contact
@app.get("/contact/v1", response_class=HTMLResponse)
async def contact_page(request: Request):
    requests_data.inc()
    return templates.TemplateResponse(request=request, name="contact.html")


@app.post("/contact/v1", response_class=HTMLResponse)
def contact_submit(contact_data: Annotated[Contact, Form()], request: Request):
    requests_data.inc()
    db = connect_to_db()
    cursor = db.cursor()
    try:
        query = "INSERT INTO contacts (first_name, last_name, email, contact_number) VALUES (%s, %s, %s, %s)"
        data = (
            contact_data.first_name,
            contact_data.last_name,
            contact_data.email,
            contact_data.contact_number
        )
        cursor.execute(query, data)
        db.commit()  # Only commit when the insert succeeded
    except Exception:
        db.rollback()
        raise
    finally:
        cursor.close()
        db.close()

    return templates.TemplateResponse(
        request=request,
        name="contact.html",
        context={"sent_message": "Information sent successfully"}
    )


# Users will create their accounts in this endpoint
@app.get("/signup/v1", response_class=HTMLResponse)
async def signup_page(request: Request):
    requests_data.inc()
    return templates.TemplateResponse(request=request, name="sign_up.html")


@app.post("/signup/v1", response_class=HTMLResponse)
def signup_submit(user: Annotated[User, Form()], request: Request):
    requests_data.inc()
    try:
        with db_cursor() as cursor:
            query = "INSERT INTO users (tenant_id, first_name, last_name, email, password, age, country, reference_id) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)"
            data = (
                secrets.choice([1, 2, 3]),
                user.first_name,
                user.last_name,
                user.email,
                hash_password(user.password),
                user.age,
                user.country,
                generate_reference_id()
            )
            cursor.execute(query, data)
            new_artist_id = cursor.lastrowid

    except mysql.connector.IntegrityError:
        return templates.TemplateResponse(
            request=request,
            name="sign_up.html",
            context={"error": "An account with that email already exists"},
            status_code=400
        )

    session_token = create_jwt_token(new_artist_id, 0)
    success_response = RedirectResponse(url="/user_home", status_code=303)
    set_session_cookie(success_response, session_token)
    return success_response


# Login rate limit (stored in Redis, notes expire on their own)
LOGIN_MAX_FAILS = 5
LOGIN_LOCK_SECONDS = 15 * 60

# If there is an IP address or the IP address is unknown
def login_fail_key(request: Request, email: str) -> str:
    ip = request.client.host if request.client else "unknown"
    return f"login_fail:{ip}:{email.strip().lower()}"

def login_is_locked(key: str) -> bool:
    # Fails open: if Redis is down, login still works
    try:
        count = redis_db().get(key)
    except redis.RedisError:
        return False
    return count is not None and int(count) >= LOGIN_MAX_FAILS

def login_record_failure(key: str) -> None:
    try:
        pipe = redis_db().pipeline()
        pipe.incr(key)
        pipe.expire(key, LOGIN_LOCK_SECONDS)
        pipe.execute()
    except redis.RedisError:
        pass

def login_clear_failures(key: str) -> None:
    try:
        redis_db().delete(key)
    except redis.RedisError:
        pass

# Shows the login page
@app.get("/login/v1", response_class=HTMLResponse)
async def login_page(request: Request):
    requests_data.inc()
    return templates.TemplateResponse(request=request, name="log_in.html")


# For gathering information from the user
@app.post("/login/v1", response_class=HTMLResponse)
def login_submit(request: Request, email: str = Form(), password: str = Form()):
    requests_data.inc()
    login_failed = templates.TemplateResponse(
        request=request,
        name="log_in.html",
        context={"error": "Incorrect email or password"},
        status_code=401
    )

    fail_key = login_fail_key(request, email)
    if login_is_locked(fail_key):
        return templates.TemplateResponse(
            request=request,
            name="log_in.html",
            context={"error": "Too many failed attempts. Try again in 15 minutes."},
            status_code=429
        )

    try:
        with db_cursor(True) as cursor:
            cursor.execute("SELECT artist_id, token_version, password FROM users WHERE email = %s", (email,))
            user = cursor.fetchone()

            # Always run bcrypt, even for an unknown email, so the response
            # time doesn't reveal whether the email is registered
            if user is None:
                verify_password(password, DUMMY_PASSWORD_HASH)
                login_record_failure(fail_key)
                return login_failed
            if not verify_password(password, user["password"]):
                login_record_failure(fail_key)
                return login_failed

            # New token on every login so an old/stolen cookie stops working
            session_token = create_jwt_token(user["artist_id"], user["token_version"])
            cursor.execute(
                "UPDATE users SET session_id = %s, expires_at = %s WHERE email = %s",
                (session_token, expiration_date(), email)
            )
    except mysql.connector.IntegrityError:
        return login_failed

    login_clear_failures(fail_key)
    success_response = RedirectResponse(url="/user_home", status_code=303)
    # The cookie must go on the response that is actually returned
    set_session_cookie(success_response, session_token)
    return success_response

