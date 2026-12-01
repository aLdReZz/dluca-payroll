import { getSaveStatus } from './saveStatus.js';

let prompt;
export function needsLeaveConfirmation(status = getSaveStatus()) {
  return status.pending || status.unsaved || status.errors.length > 0;
}
export function registerLeavePrompt(handler) {
  prompt = handler;
  return () => { if (prompt === handler) prompt = undefined; };
}
// Draft IDs scope a modal dismissal; routes and sign-out check every draft.
export function leaveStatus(options = {}) {
  return getSaveStatus(options.draftIds);
}
export async function requestLeave(options = {}) {
  if (!needsLeaveConfirmation(leaveStatus(options))) return true;
  // Fail closed if a guard is not mounted (e.g. an interrupted app startup).
  if (!prompt) return false;
  const accepted = await prompt(options);
  // A save can begin while the confirmation is open. Never interrupt it.
  return !!accepted && !leaveStatus(options).pending;
}

export async function runAfterLeave(action, options = {}) {
  if (!await requestLeave(options) || leaveStatus(options).pending) return false;
  return action();
}
