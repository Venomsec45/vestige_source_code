// Interactivity for the Log In and Sign Up forms.
//
// The same file is loaded by log_in.html and sign_up.html. Each section first
// looks for its input and quietly does nothing when the page doesn't have it
// (the log in page has no age, country, or password checker).
//
// The checks here are for the user's convenience only. The server
// (vestige_api.py) still validates everything, because anything that runs in
// the browser can be bypassed.

(function () {
    "use strict";

    // name@example.com : something, an @, something, a dot, 2+ characters
    const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

    const AGE_MIN = 18;
    const AGE_MAX = 90;

    // Every requirement the password must meet. "missing" is the text shown
    // under the lines while that requirement is still not met.
    const PASSWORD_RULES = [
        { test: (value) => /[a-z]/.test(value), missing: "Add a lowercase letter (a-z)" },
        { test: (value) => /[A-Z]/.test(value), missing: "Add an uppercase letter (A-Z)" },
        { test: (value) => /[0-9]/.test(value), missing: "Add a number (0-9)" },
        { test: (value) => /[^A-Za-z0-9\s]/.test(value), missing: "Add a special character (!@#$)" },
        { test: (value) => value.length >= 8, missing: "Use at least 8 characters" },
    ];


    // ---------- Shared helper ----------

    // Connects an input to the small hint text underneath it.
    //
    // validate(value) must return:
    //   null                        -> the input is empty, show the default hint
    //   { ok: true,  message: "" }  -> valid, show the message in green
    //   { ok: false, message: "" }  -> invalid, show the message in red
    //
    // Errors only turn red after the user leaves the input once, so nobody
    // is told off while they are still typing.
    function watchField(input, hint, validate) {
        const defaultHint = hint.textContent;
        let touched = false;

        function refresh() {
            const result = validate(input.value);

            input.classList.remove("is_valid", "is_invalid");
            hint.classList.remove("is_ok", "is_error");

            if (result === null) {
                hint.textContent = defaultHint;
                input.setCustomValidity("");
                return;
            }

            // A non-empty custom validity message stops the form from submitting
            input.setCustomValidity(result.ok ? "" : result.message);

            if (result.ok) {
                hint.textContent = result.message;
                hint.classList.add("is_ok");
                input.classList.add("is_valid");
            } else if (touched) {
                hint.textContent = result.message;
                hint.classList.add("is_error");
                input.classList.add("is_invalid");
            } else {
                hint.textContent = defaultHint;
            }
        }

        input.addEventListener("input", refresh);
        input.addEventListener("change", refresh);
        input.addEventListener("blur", function () {
            touched = true;
            refresh();
        });

        // The browser may have pre-filled the input (autofill, back button)
        if (input.value !== "") {
            touched = true;
        }
        refresh();
    }


    // ---------- Email (log in + sign up) ----------

    const email = document.getElementById("email");
    const emailHint = document.getElementById("email_hint");

    if (email && emailHint) {
        watchField(email, emailHint, function (value) {
            const trimmed = value.trim();
            if (trimmed === "") {
                return null;
            }
            if (EMAIL_FORMAT.test(trimmed)) {
                return { ok: true, message: "Email format looks good" };
            }
            return { ok: false, message: "Use the format name@example.com" };
        });
    }


    // ---------- Password requirement checker (sign up) ----------

    // Five horizontal lines sit in one row under the password input. Each
    // requirement the password meets turns one more line green, filling from
    // the left. The text under the lines names the next requirement to fix.
    const password = document.getElementById("password");
    const passwordMeter = document.getElementById("password_meter");
    const passwordHint = document.getElementById("password_hint");

    if (password && passwordMeter && passwordHint) {
        const bars = passwordMeter.querySelectorAll(".meter_bar");

        function checkPassword() {
            const value = password.value;
            const missing = PASSWORD_RULES.filter((rule) => !rule.test(value));
            const metCount = PASSWORD_RULES.length - missing.length;
            const allMet = missing.length === 0;

            bars.forEach(function (bar, index) {
                bar.classList.toggle("is_met", index < metCount);
            });

            passwordHint.textContent = allMet ? "All password requirements met" : missing[0].missing;
            passwordHint.classList.toggle("is_ok", allMet);
            password.classList.toggle("is_valid", allMet);

            // A non-empty custom validity message stops the form from submitting
            password.setCustomValidity(
                allMet || value === "" ? "" : "The password does not meet all of the requirements yet"
            );
        }

        password.addEventListener("input", checkPassword);
        checkPassword();
    }


    // ---------- Age checker (sign up) ----------

    const age = document.getElementById("age");
    const ageHint = document.getElementById("age_hint");

    if (age && ageHint) {
        // A number input still accepts "e", "+", "-" and "." (for values such
        // as 1e5 or -2.5). An age is a whole number, so block those keys.
        age.addEventListener("keydown", function (event) {
            if (["e", "E", "+", "-", ".", ","].includes(event.key)) {
                event.preventDefault();
            }
        });

        watchField(age, ageHint, function (value) {
            if (value === "") {
                return null;
            }
            const years = Number(value);
            if (Number.isInteger(years) && years >= AGE_MIN && years <= AGE_MAX) {
                return { ok: true, message: "Age accepted" };
            }
            return { ok: false, message: "Age must be between " + AGE_MIN + " and " + AGE_MAX };
        });
    }


    // ---------- Country dropdown (sign up) ----------

    // The dropdown and its arrow are plain HTML and CSS. JavaScript only
    // greys out the text while the "Select a country" placeholder is showing.
    const country = document.getElementById("country");

    if (country) {
        function markCountry() {
            country.classList.toggle("is_placeholder", country.value === "");
            country.classList.toggle("is_valid", country.value !== "");
        }

        country.addEventListener("change", markCountry);
        markCountry();
    }


    // ---------- Show / hide password (log in and sign up) ----------

    // The eye button flips the password input between hidden dots and plain
    // text. aria-pressed tells screen readers whether the password is visible.
    const passwordToggle = document.querySelector(".password_toggle");

    if (password && passwordToggle) {
        passwordToggle.addEventListener("click", function () {
            const showing = password.type === "text";
            password.type = showing ? "password" : "text";
            passwordToggle.setAttribute("aria-pressed", String(!showing));
            passwordToggle.setAttribute("aria-label", showing ? "Show password" : "Hide password");
        });
    }
})();
