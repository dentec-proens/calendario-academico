let lockCount = 0;
let savedOverflow = '';

/** Ref-counted scroll lock so stacked native dialogs never leave the document unscrollable. */
export function lockDocumentScroll() {
  if (lockCount === 0) {
    savedOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
  }
  lockCount++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) document.documentElement.style.overflow = savedOverflow;
  };
}
