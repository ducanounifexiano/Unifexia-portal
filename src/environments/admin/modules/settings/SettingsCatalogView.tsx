import { useState } from 'react';
import {
  ArrowRight,
  Copy,
  FileText,
  KeyRound,
  Layers,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { CoatOfArmsSlot } from '../../../../components/layout/CoatOfArmsSlot';
import { getLocationMatchedServicesAndCalls } from '../../../../components/institutional/PublicLocationModulesBand';
import {
  buildPageLocationKey,
  PUBLIC_PORTAL_CONFIGURABLE_PAGES,
} from '../../../../lib/portalDestinations';
import { resolveEffectiveDesignSettings } from '../../../../lib/portalTheme';
import { rotateSystemRecoveryConfig } from '../../../../lib/firebase/services/adminService';
import type {
  DocumentServiceRecord,
  InstitutionalCallRecord,
  PortalConfigRecord,
  PortalPageConfigRecord,
  SystemAdminBootstrapRecord,
} from '../../../../types/portal';

interface CapabilitiesResponse {
  tokenVerificationOnServer?: boolean;
  firestoreDatabaseId?: string;
  setupLocked?: boolean;
  bootstrapSecretConfigured?: boolean;
  emailPasswordProviderNote?: string;
  storageRulesNote?: string;
}

interface SettingsCatalogViewProps {
  publishedDesign: PortalConfigRecord | null;
  draftDesign: PortalConfigRecord | null;
  publishedPages: Record<string, PortalPageConfigRecord>;
  draftPages: Record<string, PortalPageConfigRecord>;
  documentServices: DocumentServiceRecord[];
  calls: InstitutionalCallRecord[];
  bootstrapRecord: SystemAdminBootstrapRecord | null;
  capabilities: CapabilitiesResponse | null;
  actorUid: string;
  actorEmail: string;
  onRefresh: () => Promise<void>;
  onOpenDesign: () => void;
  onOpenPage: (pageKey: string, subpageKey?: string) => void;
}

export function SettingsCatalogView({
  publishedDesign,
  draftDesign,
  publishedPages,
  draftPages,
  documentServices,
  calls,
  bootstrapRecord,
  capabilities,
  actorUid,
  actorEmail,
  onRefresh,
  onOpenDesign,
  onOpenPage,
}: SettingsCatalogViewProps) {
  const effectiveDesign = resolveEffectiveDesignSettings(draftDesign || publishedDesign);
  const effectiveCoat =
    draftDesign?.coatOfArmsUrl || publishedDesign?.coatOfArmsUrl || '';
  const hasPendingDesignDraft = Boolean(
    draftDesign &&
      (!publishedDesign ||
        (draftDesign.version || 0) > (publishedDesign.version || 0)),
  );

  // Recuperación de emergencia (solo rotación de clave maestra; nunca gestión de cuentas/RBAC)
  const [showSecurityDrawer, setShowSecurityDrawer] = useState(false);
  const [recoveryEmailInput, setRecoveryEmailInput] = useState(
    bootstrapRecord?.recoveryEmail || actorEmail || '',
  );
  const [rotatingRecovery, setRotatingRecovery] = useState(false);
  const [newRotatedKey, setNewRotatedKey] = useState<string | null>(null);
  const [securityFeedback, setSecurityFeedback] = useState<string | null>(null);

  const handleRotateRecoveryKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorEmail) return;
    setRotatingRecovery(true);
    setSecurityFeedback(null);
    try {
      const res = await rotateSystemRecoveryConfig({
        recoveryEmail: recoveryEmailInput,
        actorUid,
        actorEmail,
      });
      setNewRotatedKey(res.recoveryKey);
      setSecurityFeedback(
        `Clave de recuperación rotada correctamente para ${res.recoveryEmail}.`,
      );
      await onRefresh();
    } catch (err) {
      setSecurityFeedback(
        err instanceof Error ? err.message : 'No se pudo rotar la clave.',
      );
    } finally {
      setRotatingRecovery(false);
    }
  };

  return (
    <div className="space-y-8 min-w-0">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-5">
        <div className="space-y-1.5 max-w-3xl">
          <p className="text-xs uppercase tracking-widest text-gold font-semibold">
            Módulo 12 · Catálogo Editorial e Identidad Visual
          </p>
          <h3 className="font-serif text-3xl font-semibold text-ink">
            Configuración y Ajustes del Portal Público
          </h3>
          <p className="text-sm text-ink-muted leading-relaxed">
            Seleccione <strong>Diseño Institucional</strong> para administrar los elementos visuales globales o elija cualquier página real del portal para editar su contenido informativo, previsualizar cambios en borrador y publicar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowSecurityDrawer((v) => !v)}
            className="rounded-[4px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:bg-canvas"
          >
            <Lock className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Seguridad del sistema</span>
          </button>
          <button
            type="button"
            onClick={() => void onRefresh()}
            className="rounded-[4px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Actualizar catálogo</span>
          </button>
        </div>
      </div>

      {/* Entrada independiente: Diseño Institucional */}
      <section className="rounded-[4px] border border-gold-border bg-surface p-5 sm:p-7 shadow-[0_2px_10px_rgba(9,29,58,0.05)]">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="flex items-start gap-4 min-w-0">
            <div className="rounded-[4px] border border-hairline bg-canvas p-2 shrink-0">
              <CoatOfArmsSlot src={effectiveCoat || undefined} variant="compact" />
            </div>
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-gold">
                  <Palette className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Identidad Visual Global</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-ink">
                  {publishedDesign
                    ? `Publicado v${publishedDesign.version || 1}`
                    : 'Configuración base oficial'}
                </span>
                {hasPendingDesignDraft && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-accent">
                      Borrador pendiente de publicar
                    </span>
                  </>
                )}
              </div>

              <h4 className="font-serif text-2xl font-semibold text-ink">
                Diseño Institucional
              </h4>

              <p className="text-sm text-ink-muted max-w-2xl leading-relaxed">
                Administra el logotipo, escudo oficial, bandera, denominación pública del portal, paleta cromática oficial, recursos gráficos compartidos y enlace oficial de la Constitución con previsualización previa antes de aplicar.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <div className="flex items-center gap-1.5" aria-label="Paleta cromática activa">
                  {[
                    effectiveDesign.themeColors.navyDeep,
                    effectiveDesign.themeColors.accent,
                    effectiveDesign.themeColors.green,
                    effectiveDesign.themeColors.goldTrim,
                    effectiveDesign.themeColors.canvas,
                  ].map((hex, i) => (
                    <span
                      key={`${hex}-${i}`}
                      title={hex}
                      className="h-4 w-4 rounded-[2px] border border-hairline"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
                <span className="text-xs text-ink-muted truncate">
                  {effectiveDesign.portalTitle}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenDesign}
            className="rounded-[4px] self-start lg:self-center inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-semibold bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <span>Configurar Diseño Institucional</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* Catálogo dinámico de páginas y subpáginas reales del portal */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2 border-b border-hairline pb-3">
          <div>
            <p className="text-xs uppercase tracking-widest text-accent font-semibold">
              Estructura Real de Navegación ({PUBLIC_PORTAL_CONFIGURABLE_PAGES.length} páginas)
            </p>
            <h4 className="font-serif text-2xl font-semibold text-ink">
              Páginas y Subpáginas del Portal Público
            </h4>
          </div>
          <p className="text-xs text-ink-muted">
            Catálogo sincronizado dinámicamente con la navegación del portal.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {PUBLIC_PORTAL_CONFIGURABLE_PAGES.map((page) => {
            const locKey = buildPageLocationKey(page.pageKey, '');
            const pub = publishedPages[locKey];
            const draft = draftPages[locKey];
            const { matchedServices, matchedCalls } = getLocationMatchedServicesAndCalls(
              page.pageKey,
              '',
              documentServices,
              calls,
              false,
            );
            const hasPendingDraft = Boolean(
              draft && (!pub || draft.version > pub.version),
            );

            return (
              <article
                key={page.pageKey}
                className="min-w-0 rounded-[4px] border border-hairline bg-surface p-5 flex flex-col justify-between gap-4 hover:border-accent/50 transition-colors"
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-gold tabular-nums">
                      Sección {page.order} · {page.path}
                    </span>
                    <span
                      className={`font-semibold ${
                        hasPendingDraft
                          ? 'text-accent'
                          : pub
                            ? 'text-green'
                            : 'text-ink-muted'
                      }`}
                    >
                      {hasPendingDraft
                        ? 'Borrador guardado'
                        : pub
                          ? `Publicado v${pub.version}`
                          : 'Predeterminado'}
                    </span>
                  </div>

                  <h5 className="font-serif text-xl font-semibold text-ink break-words">
                    {page.label}
                  </h5>

                  <p className="text-xs text-ink-muted leading-relaxed line-clamp-2">
                    {page.summary}
                  </p>

                  {page.subpages.length > 0 && (
                    <div className="pt-2 border-t border-hairline space-y-1.5">
                      <p className="text-[11px] uppercase tracking-wider text-ink-muted font-semibold flex items-center gap-1.5">
                        <Layers className="h-3 w-3 text-accent" aria-hidden="true" />
                        <span>Subpáginas independientes ({page.subpages.length}):</span>
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {page.subpages.map((sub) => {
                          const subKey = buildPageLocationKey(page.pageKey, sub.subpageKey);
                          const subDraft = draftPages[subKey];
                          const subPub = publishedPages[subKey];
                          const subState =
                            subDraft && (!subPub || subDraft.version > subPub.version)
                              ? ' · borrador'
                              : subPub
                                ? ` · v${subPub.version}`
                                : '';
                          return (
                            <button
                              key={sub.subpageKey}
                              type="button"
                              onClick={() => onOpenPage(page.pageKey, sub.subpageKey)}
                              className="rounded-[3px] px-2.5 py-1 text-[11px] font-medium border border-hairline bg-canvas text-ink hover:border-accent hover:text-accent transition-colors"
                            >
                              {sub.label}
                              {subState}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {page.allowsServicesAndCalls &&
                    (matchedServices.length > 0 || matchedCalls.length > 0) && (
                      <p className="text-[11px] text-ink-muted pt-1 flex items-center gap-1.5">
                        <FileText className="h-3 w-3 text-accent shrink-0" aria-hidden="true" />
                        <span>
                          {matchedServices.length} servicio(s) y {matchedCalls.length} convocatoria(s) prioritarias en esta ubicación
                        </span>
                      </p>
                    )}
                </div>

                <button
                  type="button"
                  onClick={() => onOpenPage(page.pageKey, '')}
                  className="rounded-[4px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold border border-accent/40 bg-accent-soft/50 text-accent hover:bg-accent hover:text-accent-ink transition-colors min-h-[40px]"
                >
                  <span>Administrar página</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      </section>

      {/* Nota explícita de separación modular */}
      <aside className="rounded-[4px] border border-hairline bg-surface-muted p-4 sm:p-5 flex items-start gap-3 text-xs text-ink-muted leading-relaxed">
        <ShieldCheck className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold text-ink">
            Delimitación de responsabilidades entre módulos
          </p>
          <p>
            Los servicios documentales se administran únicamente en <strong>Documentación</strong>; las convocatorias en <strong>Convocatorias</strong>; y las cuentas administrativas, categorías y permisos generales en <strong>Autoridades y Directorio</strong>. Cuando una página tenga servicios o convocatorias asignadas en esos módulos, el portal los muestra automáticamente en primer lugar antes del contenido informativo configurado aquí.
          </p>
        </div>
      </aside>

      {/* Seguridad inicial y rotación de clave de recuperación (sin edición de cuentas ni RBAC) */}
      {showSecurityDrawer && (
        <section className="rounded-[4px] border border-hairline bg-surface p-5 space-y-5">
          <div className="flex items-center justify-between gap-2 border-b border-hairline pb-3">
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-accent" aria-hidden="true" />
              <h4 className="font-serif text-lg font-semibold text-ink">
                Seguridad de Infraestructura y Clave de Recuperación Maestra
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setShowSecurityDrawer(false)}
              className="text-xs text-ink-muted hover:text-ink underline"
            >
              Ocultar
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs bg-surface-muted border border-hairline p-3.5">
            <div>
              <p className="uppercase tracking-wider text-ink-muted">Asistente inicial</p>
              <p className="mt-1 font-semibold text-ink">
                {bootstrapRecord?.setupLocked || capabilities?.setupLocked
                  ? 'Bloqueado permanentemente'
                  : 'Pendiente'}
              </p>
            </div>
            <div>
              <p className="uppercase tracking-wider text-ink-muted">Base Firestore</p>
              <p className="mt-1 font-mono text-ink">
                {capabilities?.firestoreDatabaseId || 'Predeterminada'}
              </p>
            </div>
            <div>
              <p className="uppercase tracking-wider text-ink-muted">Verificación en servidor</p>
              <p className="mt-1 font-semibold text-ink">
                {capabilities?.tokenVerificationOnServer ? 'Operativa' : 'Pendiente'}
              </p>
            </div>
          </div>

          <form onSubmit={handleRotateRecoveryKey} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div className="sm:col-span-2">
              <label className="block text-xs text-ink-muted mb-1">
                Correo verificado autorizado para recuperación de emergencia
              </label>
              <input
                type="email"
                required
                value={recoveryEmailInput}
                onChange={(e) => setRecoveryEmailInput(e.target.value)}
                className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={rotatingRecovery}
              className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 min-h-[38px]"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {rotatingRecovery ? 'Rotando...' : 'Rotar clave de recuperación'}
              </span>
            </button>
          </form>

          {securityFeedback && (
            <p className="text-xs text-ink bg-canvas border border-hairline p-3 rounded-[4px]">
              {securityFeedback}
            </p>
          )}

          {newRotatedKey && (
            <div className="border border-gold/60 bg-surface-muted p-4 space-y-2 rounded-[4px]">
              <p className="text-xs font-semibold uppercase tracking-wider text-gold">
                Nueva clave generada (guárdela fuera del navegador; no se volverá a mostrar)
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-hairline px-3 py-2">
                <code className="font-mono text-xs font-semibold text-ink break-all">
                  {newRotatedKey}
                </code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(newRotatedKey)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-hairline bg-surface-muted"
                >
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copiar</span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
