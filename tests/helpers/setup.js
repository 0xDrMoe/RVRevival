// Runs before every test file: shared bot-wide state starts fresh for each test.
import { beforeEach } from "vitest";
import { resetCardFallback } from "../../src/messages/cards.js";
import { resetFormFallback } from "../../src/messages/forms.js";
import { resetDms } from "../../src/utils/dms.js";
import { usePlanStore } from "../../src/plans/plans.js";

beforeEach(() => {
  resetDms();
  resetCardFallback();
  resetFormFallback();
  usePlanStore(null);
});
