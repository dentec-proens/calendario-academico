import { Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  hasInternalDates,
  proensLayout,
  type PrintVersion,
} from '#src/printing/calendar-layout.ts';
import logoUrl from '../../../../assets/printing/ifpr-logo.png?url';
import { Button } from '../../../components/ui/Button.tsx';
import { useCalendarEditor } from '../session/CalendarEditorProvider.tsx';
import { useCalendarExport } from '../export/CalendarExportProvider.tsx';
import '../../../../assets/printing/calendar.css';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { ChoiceGroup } from '../../../components/ui/ChoiceGroup.tsx';
import { applicationSearch } from '../../../app/search.ts';

const portal = typeof __PORTAL_VERSION__ === 'string' ? __PORTAL_VERSION__ : '';

const printVersions = [
  { value: 'official', label: 'Versão oficial (sem datas internas)' },
  { value: 'complete', label: 'Versão completa (com datas internas)' },
] as const;

export default function CalendarPreviewSection() {
  const { state, events, evaluation, record, dirty } = useCalendarEditor();
  const exporting = useCalendarExport();
  const search = applicationSearch(useSearch({ from: '__root__' }));
  const navigate = useNavigate();
  // The choice exists only while the calendar has internal dates (art. 18); otherwise, and by
  // default, the preview and the print are the official version.
  const internal = hasInternalDates(events);
  const version: PrintVersion =
    internal && search.impressao === 'completa' ? 'complete' : 'official';
  // The copy is dated when the browser prints it, through the button or its own shortcut: the
  // preview is drawn long before. The render must finish before the browser lays out the pages.
  const [issuedAt, setIssuedAt] = useState<Date | null>(null);
  useEffect(() => {
    const stamp = () => flushSync(() => setIssuedAt(new Date()));
    window.addEventListener('beforeprint', stamp);
    return () => window.removeEventListener('beforeprint', stamp);
  }, []);
  return (
    <section id="calendar" className="view">
      <div className="panel">
        <div className="calendar-heading">
          <h3 id="calendar-title">
            {state.year} · {state.campus}
          </h3>
          <div className="actions">
            <Button
              id="print"
              disabled={exporting.pending}
              onClick={() => {
                void exporting.print(version);
              }}
            >
              <Printer aria-hidden="true" /> Imprimir ou salvar PDF
            </Button>
          </div>
        </div>
        {internal && (
          <div className="print-version">
            <ChoiceGroup
              id="print-version"
              label="Versão impressa"
              value={version}
              options={printVersions}
              aria-describedby="print-version-help"
              onValueChange={(next) => {
                void navigate({
                  to: '/calendarios/$calendarId/visualizar',
                  params: { calendarId: record.id },
                  search: (previous) => ({
                    ...previous,
                    impressao: next === 'complete' ? ('completa' as const) : undefined,
                  }),
                  replace: true,
                  hashScrollIntoView: false,
                });
              }}
            />
            <p id="print-version-help" className="help">
              A versão enviada à Proens e publicada é a oficial. A versão completa acrescenta as
              datas de organização interna do campus (art. 18) e não substitui o calendário oficial.
            </p>
          </div>
        )}
        {dirty && (
          <p role="status">
            Prévia das alterações aplicadas. A impressão aguarda confirmação do salvamento.
          </p>
        )}
        <div
          id="months"
          dangerouslySetInnerHTML={{
            __html: proensLayout(
              state,
              events,
              evaluation,
              record,
              logoUrl,
              version,
              issuedAt ? { at: issuedAt, calendarVersion: record.version, portal } : undefined,
            ),
          }}
        />
      </div>
    </section>
  );
}
