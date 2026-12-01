// Refresh an unchanged legacy import's UI from one authoritative sale/detail
// snapshot. Validity survives promise completion but not a newer live event,
// another login, or an inactive sales area. React may defer the state updaters.
export async function reconcileImportedSales({ read, isCurrent, getRevision, publish }) {
  if (!isCurrent()) return;
  const revision = getRevision();
  const canApply = () => isCurrent() && getRevision() === revision;
  let snapshot;
  try { snapshot = await read({ isCurrent: canApply }); }
  catch (error) { if (canApply()) throw error; return; }
  if (snapshot && canApply()) publish(snapshot, canApply);
}
