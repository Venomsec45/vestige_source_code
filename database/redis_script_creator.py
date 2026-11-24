import argparse
import os

def argument():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", required=True, help="Enter the hostname (e.g. 127.0.0.1)")
    parser.add_argument("--port", required=True, help="Enter the port")
    parser.add_argument("--auto_decode", choices=["yes", "no"], required=True, help="Enter yes if automatically decode else no")
    return parser

args = argument().parse_args()

def create_db_script(host: str, port: str, auto_decode: str):
    if auto_decode.lower() == "yes":
        response_decode = True
    elif auto_decode.lower() == "no":
        response_decode = False
    with open(f"{os.path.dirname(__file__)}/redis_connection.py", "w") as file:
        file.write(f"""import redis

def redis_db():
    return redis.Redis(
        host="{host}",
        port={port},
        decode_responses={response_decode}
    )
""")

create_db_script(args.host, args.port, args.auto_decode)