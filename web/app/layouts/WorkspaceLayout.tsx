import { useUpdateNavigation } from '../updates/UpdateProvider.tsx';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useRouterState, useSearch } from '@tanstack/react-router';
import {
  Building2,
  CalendarDays,
  CalendarRange,
  ClipboardCheck,
  ListChecks,
  Menu,
  Users,
  ScrollText,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../../components/ui/Button.tsx';
import { BackLink } from '../../components/ui/BackLink.tsx';
import { portalPaths, type PortalPageId } from '#src/app/routes.ts';
import { useAppSession } from '../session.tsx';
import { scrollIntoView } from '../../scroll.ts';
import { AppBar } from '../AppBar.tsx';

interface NavigationItem {
  id: string;
  to: (typeof portalPaths)[PortalPageId];
  label: string;
  Icon: LucideIcon;
}

export default function WorkspaceLayout() {
  const updateNavigation = useUpdateNavigation();
  const { info, permissions, status } = useAppSession();
  const location = useRouterState({ select: (state) => state.location });
  const match = useRouterState({ select: (state) => state.matches.at(-1) });
  const metadata = match?.staticData;
  const activePath = match?.pathname ?? location.pathname;
  const [openAt, setOpenAt] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(location.pathname);
  const title = metadata?.title ?? 'Calendários';
  const page = metadata?.page;
  const administration =
    page === 'review-panel' ||
    page === 'campuses' ||
    page === 'accounts' ||
    page === 'online-users' ||
    (page === 'logs' && info.user.role !== 'CAMPUS');
  const navigation: NavigationItem[] = [
    ...(permissions.editCalendars
      ? [{ id: 'calendars', to: portalPaths.calendars, label: 'Calendários', Icon: CalendarDays }]
      : []),
    {
      id: 'institution-events',
      to: portalPaths['institution-events'],
      label: 'Feriados e eventos institucionais',
      Icon: CalendarRange,
    },
    { id: 'rules', to: portalPaths.rules, label: 'Regras do calendário', Icon: ListChecks },
  ];
  const administrative: NavigationItem[] = [
    ...(permissions.reviewCalendars
      ? [
          {
            id: 'review-panel',
            to: portalPaths['review-panel'],
            label: 'Revisões e pareceres',
            Icon: ClipboardCheck,
          },
        ]
      : []),
    ...(permissions.viewCampuses
      ? [{ id: 'campuses', to: portalPaths.campuses, label: 'Campi', Icon: Building2 }]
      : []),
    ...(permissions.manageAccounts
      ? [{ id: 'accounts', to: portalPaths.accounts, label: 'Contas e acessos', Icon: Users }]
      : []),
    ...(permissions.viewOnlineUsers
      ? [
          {
            id: 'online-users',
            to: portalPaths['online-users'],
            label: 'Usuários online',
            Icon: Users,
          },
        ]
      : []),
  ];
  // The operation log belongs with the area it audits: the campus's own work, or administration.
  const audit: NavigationItem = {
    id: 'logs',
    to: portalPaths.logs,
    label: 'Registros',
    Icon: ScrollText,
  };
  if (info.user.role === 'CAMPUS') navigation.push(audit);
  else administrative.push(audit);
  const back = [...navigation, ...administrative].find(({ id }) => id === metadata?.back);
  // The trail returns to the list as it was left: only its filters, never a one-off notice.
  const { campus, situacao, responsavel, aba, busca } = useSearch({ strict: false });
  useEffect(() => {
    document.title = `${title} · PROENS`;
    if (previous.current === activePath) return;
    if (metadata?.creating) {
      previous.current = activePath;
      return;
    }
    const originFocus = document.activeElement;
    const frame = requestAnimationFrame(() => {
      previous.current = activePath;
      const active = document.activeElement;
      if (active !== originFocus && active !== document.body) return;
      heading.current?.focus({ preventScroll: true });
      scrollIntoView(heading.current, { block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [activePath, metadata?.creating, title]);
  function links(items: NavigationItem[]) {
    return items.map(({ id, to, label, Icon }) => (
      <Link
        onClick={updateNavigation ?? undefined}
        key={id}
        to={to}
        className={'sidebar-link' + (page === id ? ' active' : '')}
        data-page={id}
        id={id === 'accounts' ? 'admin-tab' : id === 'review-panel' ? 'review-tab' : undefined}
        aria-current={page === id ? 'page' : undefined}
      >
        <Icon aria-hidden="true" size={18} /> {label}
      </Link>
    ));
  }
  const Trail = metadata?.wide ? AppBar : Fragment;
  return (
    <section
      id="workspace"
      className="portal-workspace"
      data-area={administration ? 'admin' : 'shared'}
      data-wide={metadata?.wide || undefined}
    >
      <a className="skip-navigation" href="#panel-title">
        Ir para o conteúdo
      </a>
      {/* A wide page keeps only the way back: the navigation would take the room its work needs. */}
      {metadata?.wide ? null : (
        <>
          <Button
            type="button"
            variant="secondary"
            className="sidebar-toggle"
            aria-expanded={openAt === location.pathname}
            aria-controls="portal-navigation"
            onClick={() => setOpenAt(openAt === location.pathname ? null : location.pathname)}
          >
            <Menu size={18} aria-hidden="true" /> Navegação · {title}
          </Button>
          <aside className="portal-sidebar" data-open={openAt === location.pathname}>
            <nav id="portal-navigation" aria-label="Seções do portal">
              <div className="navigation-group shared-navigation">
                <h2>Calendários e referências</h2>
                {!permissions.selectCampus ? (
                  <p>{info.campuses.find((campus) => campus.id === info.user.campusId)?.name}</p>
                ) : null}
                {links(navigation)}
              </div>
              {administrative.length ? (
                <div className="navigation-group admin-navigation">
                  <h2>Administração</h2>
                  {links(administrative)}
                </div>
              ) : null}
            </nav>
          </aside>
        </>
      )}
      <div className="portal-content">
        {back ? (
          // A wide page has its way back in the bar, with the rest of what it works with.
          <Trail>
            <BackLink to={back.to} search={{ campus, situacao, responsavel, aba, busca }}>
              {back.label}
            </BackLink>
          </Trail>
        ) : null}
        {/* The bar names a wide page by what it works on; its title stays for who does not see it. */}
        <div className={metadata?.wide ? 'workspace-heading visually-hidden' : 'workspace-heading'}>
          <h1 id="panel-title" ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {!status.hosted ? (
            <p id="deployment-note" className="help">
              Desenvolvimento
            </p>
          ) : null}
        </div>
        <Outlet />
      </div>
    </section>
  );
}
