// "Try it yourself: design your exhibit label" on the user home page.
//
// Every control updates the preview right away. A readability check uses the
// WCAG contrast ratio, so a label that is hard to read cannot be saved.
//
// The style and the artwork title are kept in this browser only (localStorage).
// The artist name comes from the server and is never stored here.

(function () {
    "use strict";

    const STORAGE_KEY = "vestige_label_style";
    const TITLE_MAX = 40;

    const FONTS = {
        dm_sans: '"DM Sans", sans-serif',
        georgia: 'Georgia, "Times New Roman", serif',
        verdana: "Verdana, Geneva, sans-serif",
        courier: '"Courier New", Courier, monospace',
    };

    const DEFAULTS = {
        title: "Untitled",
        color: "#1a1a1a",
        background: "#ffffff",
        opacity: 100,
        size: 22,
        font: "dm_sans",
        bold: true,
        italic: false,
    };

    const form = document.getElementById("label_form");
    const label = document.getElementById("exhibit_label");

    if (!form || !label) {
        return;
    }

    const inputs = {
        title: document.getElementById("label_title"),
        color: document.getElementById("label_color"),
        background: document.getElementById("label_bg"),
        opacity: document.getElementById("label_opacity"),
        size: document.getElementById("label_size"),
        font: document.getElementById("label_font"),
        bold: document.getElementById("label_bold"),
        italic: document.getElementById("label_italic"),
    };
    const titleCount = document.getElementById("title_count");
    const opacityValue = document.getElementById("opacity_value");
    const sizeValue = document.getElementById("size_value");
    const previewTitle = document.getElementById("preview_title");
    const badge = document.getElementById("contrast_badge");
    const badgeText = document.getElementById("contrast_text");
    const hint = document.getElementById("contrast_hint");
    const saveMessage = document.getElementById("save_message");
    const resetButton = document.getElementById("label_reset");


    // ---------- Reading and checking values ----------

    const HEX_COLOR = /^#[0-9a-f]{6}$/i;

    function clampNumber(value, min, max, fallback) {
        const number = Number(value);
        if (!Number.isFinite(number)) {
            return fallback;
        }
        return Math.min(max, Math.max(min, Math.round(number)));
    }

    // Anything read from localStorage could have been edited by hand,
    // so every value is checked before it is used.
    function cleanStyle(raw) {
        const data = raw && typeof raw === "object" ? raw : {};
        return {
            title: typeof data.title === "string" ? data.title.slice(0, TITLE_MAX) : DEFAULTS.title,
            color: HEX_COLOR.test(data.color) ? data.color : DEFAULTS.color,
            background: HEX_COLOR.test(data.background) ? data.background : DEFAULTS.background,
            opacity: clampNumber(data.opacity, 40, 100, DEFAULTS.opacity),
            size: clampNumber(data.size, 16, 32, DEFAULTS.size),
            font: Object.hasOwn(FONTS, data.font) ? data.font : DEFAULTS.font,
            bold: typeof data.bold === "boolean" ? data.bold : DEFAULTS.bold,
            italic: typeof data.italic === "boolean" ? data.italic : DEFAULTS.italic,
        };
    }

    function readForm() {
        return cleanStyle({
            title: inputs.title.value,
            color: inputs.color.value,
            background: inputs.background.value,
            opacity: inputs.opacity.value,
            size: inputs.size.value,
            font: inputs.font.value,
            bold: inputs.bold.getAttribute("aria-pressed") === "true",
            italic: inputs.italic.getAttribute("aria-pressed") === "true",
        });
    }

    function fillForm(style) {
        inputs.title.value = style.title;
        inputs.color.value = style.color;
        inputs.background.value = style.background;
        inputs.opacity.value = style.opacity;
        inputs.size.value = style.size;
        inputs.font.value = style.font;
        inputs.bold.setAttribute("aria-pressed", String(style.bold));
        inputs.italic.setAttribute("aria-pressed", String(style.italic));
    }


    // ---------- Readability (WCAG contrast ratio) ----------

    function hexToRgb(hex) {
        const n = parseInt(hex.slice(1), 16);
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    }

    function luminance(rgb) {
        const [r, g, b] = rgb.map(function (channel) {
            const c = channel / 255;
            return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    // Faded text is mixed with the background, so the check uses the mixed color
    function contrastRatio(style) {
        const fg = hexToRgb(style.color);
        const bg = hexToRgb(style.background);
        const alpha = style.opacity / 100;
        const mixed = fg.map((c, i) => c * alpha + bg[i] * (1 - alpha));
        const a = luminance(mixed);
        const b = luminance(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    }

    // The artist line is the smallest text (0.75x), so it decides the rule.
    // WCAG AA: 4.5:1 for normal text, 3:1 for large text (24px, or 19px bold).
    function requiredRatio(style) {
        const smallest = style.size * 0.75;
        const isLarge = smallest >= 24 || (style.bold && smallest >= 19);
        return isLarge ? 3 : 4.5;
    }

    function readability(style) {
        const ratio = contrastRatio(style);
        const needed = requiredRatio(style);
        const ok = ratio >= needed;
        let tip = "Visitors can read this label from a distance.";

        if (!ok) {
            const darkBackground = luminance(hexToRgb(style.background)) < 0.18;
            tip = darkBackground
                ? "Tip: make the text lighter or the background darker."
                : "Tip: make the text darker or the background lighter.";
            if (style.opacity < 100) {
                tip += " Raising the text opacity also helps.";
            }
        }
        return { ok: ok, ratio: ratio, needed: needed, tip: tip };
    }


    // ---------- Preview ----------

    let savedSnapshot = "";

    function render() {
        const style = readForm();
        const alpha = style.opacity / 100;
        const [r, g, b] = hexToRgb(style.color);

        label.style.backgroundColor = style.background;
        label.style.color = "rgba(" + r + ", " + g + ", " + b + ", " + alpha + ")";
        label.style.fontSize = style.size + "px";
        label.style.fontFamily = FONTS[style.font];
        label.style.fontWeight = style.bold ? "700" : "400";
        label.style.fontStyle = style.italic ? "italic" : "normal";

        // textContent, never innerHTML: the title is shown as plain text
        previewTitle.textContent = style.title.trim() || "Untitled";

        const length = inputs.title.value.length;
        titleCount.textContent = length + " of " + TITLE_MAX + " characters";
        opacityValue.textContent = style.opacity + "%";
        sizeValue.textContent = style.size + "px";

        const result = readability(style);
        badge.classList.toggle("is_ok", result.ok);
        badge.classList.toggle("is_bad", !result.ok);
        badgeText.textContent = (result.ok ? "Easy to read" : "Hard to read") +
            " (contrast " + result.ratio.toFixed(1) + ":1, needs " + result.needed + ":1)";
        hint.textContent = result.tip;

        // Tell the user when the preview no longer matches what was saved
        if (savedSnapshot !== "" && JSON.stringify(style) !== savedSnapshot) {
            showMessage("Unsaved changes", "is_pending");
        } else if (savedSnapshot !== "" && saveMessage.classList.contains("is_pending")) {
            showMessage("", "");
        }
        return result;
    }

    function showMessage(text, kind) {
        saveMessage.textContent = text;
        saveMessage.classList.remove("is_saved", "is_error", "is_pending");
        if (kind) {
            saveMessage.classList.add(kind);
        }
    }


    // ---------- Events ----------

    form.addEventListener("input", render);

    [inputs.bold, inputs.italic].forEach(function (button) {
        button.addEventListener("click", function () {
            const pressed = button.getAttribute("aria-pressed") === "true";
            button.setAttribute("aria-pressed", String(!pressed));
            render();
        });
    });

    form.addEventListener("submit", function (event) {
        event.preventDefault();
        const style = readForm();

        if (style.title.trim() === "") {
            inputs.title.setAttribute("aria-invalid", "true");
            inputs.title.focus();
            showMessage("Not saved: add an artwork title first.", "is_error");
            return;
        }
        inputs.title.removeAttribute("aria-invalid");

        if (!render().ok) {
            showMessage("Not saved: the label is hard to read. Follow the tip above.", "is_error");
            return;
        }

        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(style));
        } catch (error) {
            showMessage("Could not save in this browser (private mode or storage full).", "is_error");
            return;
        }

        savedSnapshot = JSON.stringify(style);
        showMessage("Label saved", "is_saved");
        document.dispatchEvent(new CustomEvent("vestige:step-done", { detail: "label" }));
    });

    resetButton.addEventListener("click", function () {
        fillForm(DEFAULTS);
        inputs.title.removeAttribute("aria-invalid");
        render();
        showMessage("Back to the default style. Select Save label to keep it.", "is_pending");
    });


    // ---------- Start ----------

    function loadSaved() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            return raw ? cleanStyle(JSON.parse(raw)) : null;
        } catch (error) {
            return null;
        }
    }

    const saved = loadSaved();
    if (saved) {
        fillForm(saved);
        savedSnapshot = JSON.stringify(saved);
    }
    render();
})();
