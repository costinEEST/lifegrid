export function editorRefreshAction({ editorDate, nextDate, dirty }) {
  if (!editorDate) return "load";
  if (editorDate !== nextDate) return dirty ? "save-and-load" : "load";
  return dirty ? "preserve" : "load";
}
