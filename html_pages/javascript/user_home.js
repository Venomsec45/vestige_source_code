// "Your next steps" panel on the user home page.
//
// Progress is kept in this browser only (localStorage). It stores step names
// like "schedule", never the registration number or any personal data.

(function () {
    "use strict";

    const STORAGE_KEY = "vestige_steps_done";
    const steps = document.querySelectorAll(".step[data-step]");
    const progressText = document.getElementById("steps_progress");
    const progressFill = document.getElementById("progress_fill");

    if (steps.length === 0 || !progressText || !progressFill) {
        return;
    }

    function loadDone() {
        try {
            return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY)) || []);
        } catch (error) {
            return new Set();
        }
    }

    const done = loadDone();

    function render() {
        steps.forEach(function (step) {
            const isDone = done.has(step.dataset.step);
            step.classList.toggle("is_done", isDone);
            step.querySelector(".step_status").textContent = isDone ? "Done" : "To do";
        });
        const count = [...steps].filter((step) => done.has(step.dataset.step)).length;
        progressText.textContent = count + " of " + steps.length + " done";
        progressFill.style.width = (count / steps.length) * 100 + "%";
    }

    function markDone(name) {
        done.add(name);
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify([...done]));
        } catch (error) {
            // Private mode or storage full: progress still shows until reload
        }
        render();
    }

    // Step 1: copy the registration number
    const copyButton = document.getElementById("copy_number");
    const regNumber = document.getElementById("reg_number");

    if (copyButton && regNumber) {
        copyButton.addEventListener("click", function () {
            const text = regNumber.textContent.trim();
            navigator.clipboard.writeText(text).then(
                function () {
                    copyButton.textContent = "Copied";
                    markDone("number");
                },
                function () {
                    // Clipboard blocked: select the number so the user can copy it
                    const range = document.createRange();
                    range.selectNodeContents(regNumber);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                    copyButton.textContent = "Press Ctrl+C to copy";
                }
            );
        });
    }

    // Steps 2 and 3: done once the user opens the section
    document.querySelectorAll('.step[data-step] a.step_button:not([data-done-on-save])').forEach(function (link) {
        link.addEventListener("click", function () {
            markDone(link.closest(".step").dataset.step);
        });
    });

    // Step 4: done when label_studio.js saves a readable label
    document.addEventListener("vestige:step-done", function (event) {
        markDone(event.detail);
    });

    render();
})();
