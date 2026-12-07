import { useCallback, useEffect, useState } from 'react';
import type {
  AdminModuleId,
  MemberSectionId,
  PortalRouteMatch,
  PublicSectionId,
} from '../types/navigation';

const PUBLIC_ROUTE_MAP: Record<string, PublicSectionId> = {
  '/': 'inicio',
  '/ciudadania': 'ciudadania',
  '/nobleza': 'nobleza',
  '/clero': 'clero',
  '/gobierno': 'gobierno',
  '/convocatorias-politicas': 'convocatorias-politicas',
  '/leyes': 'leyes',
  '/fuerzas-ducanes': 'fuerzas-ducanes',
  '/periodico': 'periodico',
  '/informacion-institucional': 'informacion-institucional',
  '/verificar': 'verificar',
};

const MEMBER_ROUTE_MAP: Record<string, MemberSectionId> = {
  '/mi-espacio': 'panel-personal',
  '/mi-espacio/panel': 'panel-personal',
  '/mi-espacio/perfil': 'perfil',
  '/mi-espacio/mis-documentos': 'mis-documentos',
  '/mi-espacio/mis-solicitudes': 'mis-solicitudes',
  '/mi-espacio/documentos-institucionales': 'documentos-reservados',
  '/mi-espacio/documentos-reservados': 'documentos-reservados',
};

const ADMIN_ROUTE_MAP: Record<string, AdminModuleId> = {
  '/admin': 'panel',
  '/admin/solicitudes': 'solicitudes',
  '/admin/documentos': 'documentos',
  '/admin/leyes': 'leyes',
  '/admin/convocatorias': 'convocatorias',
  '/admin/periodico': 'periodico-admin',
  '/admin/comunicados': 'comunicados',
  '/admin/centro-firmas-sellos': 'centro-firmas-sellos',
  '/admin/oficina-documental': 'centro-firmas-sellos',
  '/admin/autoridades': 'autoridades',
  '/admin/registro': 'registro',
  '/admin/estados-institucionales': 'estados-institucionales',
  '/admin/configuracion': 'configuracion',
};

function normalizePath(pathname: string): string {
  if (!pathname || pathname === '/') {
    return '/';
  }
  const [cleanPath] = pathname.split('?');
  const trimmed = cleanPath.replace(/\/+$/, '');
  return trimmed || '/';
}

export function resolvePortalRoute(pathname: string): PortalRouteMatch {
  const path = normalizePath(pathname);

  if (path in PUBLIC_ROUTE_MAP) {
    return {
      environment: 'public',
      sectionId: PUBLIC_ROUTE_MAP[path],
      path,
    };
  }

  if (path in MEMBER_ROUTE_MAP) {
    return {
      environment: 'member',
      sectionId: MEMBER_ROUTE_MAP[path],
      path,
    };
  }

  if (path in ADMIN_ROUTE_MAP) {
    return {
      environment: 'admin',
      sectionId: ADMIN_ROUTE_MAP[path],
      path,
    };
  }

  if (path === '/admin/servicios') {
    return {
      environment: 'admin',
      sectionId: 'documentos',
      path: '/admin/documentos',
    };
  }

  return {
    environment: 'public',
    sectionId: 'inicio',
    path: '/',
  };
}

export function usePortalRouter() {
  const [currentUrl, setCurrentUrl] = useState<string>(() =>
    typeof window !== 'undefined'
      ? `${normalizePath(window.location.pathname)}${window.location.search}`
      : '/',
  );

  useEffect(() => {
    const onPopState = () => {
      setCurrentUrl(`${normalizePath(window.location.pathname)}${window.location.search}`);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((to: string) => {
    const [rawPath, rawSearch] = to.split('?');
    const nextPath = normalizePath(rawPath);
    const nextFull = rawSearch ? `${nextPath}?${rawSearch}` : nextPath;
    const currentFull = `${normalizePath(window.location.pathname)}${window.location.search}`;

    if (nextFull === currentFull) {
      return;
    }
    window.history.pushState({}, '', nextFull);
    setCurrentUrl(nextFull);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const [pathOnly, searchPart = ''] = currentUrl.split('?');
  const route = resolvePortalRoute(pathOnly);
  const queryParams = new URLSearchParams(searchPart);

  return {
    currentPath: pathOnly,
    queryParams,
    route,
    navigate,
  };
}
