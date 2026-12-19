import { useUpdateNavigation } from '../updates/UpdateProvider.tsx';
import { useEffect, useRef, useState } from 'react';
import { Link, Outlet, useRouterState, useSearch } from '@tanstack/react-router';
import {
  Building2,
  CalendarDays,
  CalendarRange,
  ChevronDown,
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
  const toggle = useRef<HTMLButtonElement>(null);
  const sections = useRef<HTMLElement>(null);
  // Open only at the page it was opened on: leaving it, also by the browser's own way back,
  // closes it for good, so that coming back does not find it open.
  if (openAt !== null && openAt !== location.pathname) setOpenAt(null);
  const open = openAt === location.pathname;
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!sections.current?.contains(event.target as Node)) setOpenAt(null);
    };
    // On the document: a click may open it without giving the button the focus.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpenAt(null);
      toggle.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  function links(items: NavigationItem[]) {
    return items.map(({ id, to, label, Icon }) => (
      <Link
        onClick={(event) => {
          setOpenAt(null);
          updateNavigation?.(event);
        }}
        key={id}
        to={to}
        className={'section-link' + (page === id ? ' active' : '')}
        data-page={id}
        id={id === 'accounts' ? 'admin-tab' : id === 'review-panel' ? 'review-tab' : undefined}
        aria-current={page === id ? 'page' : undefined}
      >
        <Icon aria-hidden="true" size={18} /> {label}
      </Link>
    ));
  }
  return (
    <section id="workspace" className="portal-workspace">
      <AppBar region="skip">
        <a className="skip-navigation" href="#panel-title">
          Ir para o conteúdo
        </a>
      </AppBar>
      <AppBar region="title">
        {back ? (
          // A page under another leads back to it, with the list as it was left.
          <BackLink to={back.to} search={{ campus, situacao, responsavel, aba, busca }}>
            {back.label}
          </BackLink>
        ) : (
          <nav
            id="portal-navigation"
            className="portal-navigation"
            aria-label="Seções do portal"
            ref={sections}
            onBlur={(event) => {
              // Focus that leaves for the page closes it; a click that takes focus nowhere does not.
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                setOpenAt(null);
            }}
          >
            {/* The name of the page is the way to the others. */}
            <Button
              type="button"
              variant="secondary"
              className="sections-toggle"
              ref={toggle}
              aria-expanded={open}
              aria-controls="portal-sections"
              onClick={() => setOpenAt(open ? null : location.pathname)}
            >
              <Menu className="sections-toggle__mark" size={18} aria-hidden="true" />
              <span className="sections-toggle__label">{title}</span>
              <ChevronDown className="sections-toggle__chevron" size={16} aria-hidden="true" />
            </Button>
            <div id="portal-sections" className="portal-sections" hidden={!open}>
              <div
                className="navigation-group shared-navigation"
                role="group"
                aria-labelledby="shared-navigation-title"
              >
                <p id="shared-navigation-title" className="navigation-group__title">
                  Calendários e referências
                </p>
                {!permissions.selectCampus ? (
                  <p className="navigation-group__campus">
                    {info.campuses.find((campus) => campus.id === info.user.campusId)?.name}
                  </p>
                ) : null}
                {links(navigation)}
              </div>
              {administrative.length ? (
                <div
                  className="navigation-group admin-navigation"
                  role="group"
                  aria-labelledby="admin-navigation-title"
                >
                  <p id="admin-navigation-title" className="navigation-group__title">
                    Administração
                  </p>
                  {links(administrative)}
                </div>
              ) : null}
            </div>
          </nav>
        )}
        {!status.hosted ? (
          <p id="deployment-note" className="app-bar__note">
            Desenvolvimento
          </p>
        ) : null}
      </AppBar>
      {/* The bar names the page; its title stays here for who does not see the bar. */}
      <h1 id="panel-title" className="visually-hidden" ref={heading} tabIndex={-1}>
        {title}
      </h1>
      <Outlet />
    </section>
  );
}
