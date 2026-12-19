import { scrollIntoView } from '../../scroll.ts';
import { Button } from '../../components/ui/Button.tsx';
import { useEffect, useRef, type ReactNode } from 'react';
import { AppBar } from '../../app/AppBar.tsx';
import { ArrowLeft, Plus } from 'lucide-react';

interface CollectionPanelProps {
  title?: string;
  actionLabel: string;
  formTitle: string;
  formOpen: boolean;
  onFormOpen: (open: boolean) => void;
  busy?: boolean;
  canCreate?: boolean;
  children: ReactNode;
  form: ReactNode;
  feedback?: ReactNode;
  toolbar?: ReactNode;
  /** Another way of creating, beside the main action. */
  secondaryAction?: ReactNode;
}

export default function CollectionPanel({
  title,
  actionLabel,
  formTitle,
  formOpen,
  onFormOpen,
  busy = false,
  canCreate = true,
  children,
  form,
  feedback,
  toolbar,
  secondaryAction,
}: CollectionPanelProps) {
  const formHeading = useRef<HTMLHeadingElement>(null);
  const previousOpen = useRef(false);

  useEffect(() => {
    if (previousOpen.current === formOpen) return;
    previousOpen.current = formOpen;
    if (!formOpen) return;
    const frame = requestAnimationFrame(() => {
      const heading = formHeading.current;
      if (!heading || heading.parentElement?.contains(document.activeElement)) return;
      heading.focus({ preventScroll: true });
      scrollIntoView(heading, { block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [formOpen]);

  return (
    <>
      {feedback}
      {/* Creating is what one does with the list: in the bar, in reach wherever it has scrolled. */}
      {!formOpen && canCreate ? (
        <AppBar region="actions">
          {secondaryAction}
          <Button
            variant="secondary"
            className="page-action"
            type="button"
            disabled={busy}
            onClick={() => onFormOpen(true)}
          >
            <Plus size={18} aria-hidden="true" /> {actionLabel}
          </Button>
        </AppBar>
      ) : null}
      {!formOpen ? (
        <div className="panel collection-list">
          <div className="collection-heading">
            {title ? <h2>{title}</h2> : null}
            {toolbar}
          </div>
          {children}
        </div>
      ) : canCreate ? (
        <div className="panel collection-form">
          <Button
            type="button"
            variant="secondary"
            className="collection-back"
            disabled={busy}
            onClick={() => onFormOpen(false)}
          >
            <ArrowLeft size={18} aria-hidden="true" /> Voltar à lista
          </Button>
          <h2 ref={formHeading} tabIndex={-1}>
            {formTitle}
          </h2>
          {form}
        </div>
      ) : null}
    </>
  );
}
