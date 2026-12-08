/** The feedback page: its form sent to Hub Nexus (feedback-form.ts). */
import { wireFeedbackForm } from "./feedback-form.ts";

const form = document.querySelector<HTMLFormElement>("#feedback-form");
if (form) wireFeedbackForm(form);
