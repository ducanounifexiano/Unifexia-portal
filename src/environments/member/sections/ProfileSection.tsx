import { useState } from 'react';
import { Lock } from 'lucide-react';
import { AVATAR_PRESET_OPTIONS, AvatarCrest } from '../../../components/ui/AvatarCrest';
import { useI18n } from '../../../i18n';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import { updateSelfProfile } from '../../../lib/firebase/services/memberService';
import type { AvatarPreset, UserAccountRecord } from '../../../types/portal';

interface ProfileSectionProps {
  accountRecord: UserAccountRecord;
  onNavigate: (path: string) => void;
}

export function ProfileSection({ accountRecord, onNavigate }: ProfileSectionProps) {
  const { t } = useI18n();
  const { user, changeUserPassword } = useFirebase();

  const [username, setUsername] = useState(accountRecord.username);
  const [displayName, setDisplayName] = useState(accountRecord.displayName);
  const [avatarPreset, setAvatarPreset] = useState<AvatarPreset>(accountRecord.avatarPreset);
  const [emailNotifications, setEmailNotifications] = useState(
    accountRecord.emailNotifications,
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const hasPasswordProvider = Boolean(
    user?.providerData?.some((p) => p.providerId === 'password'),
  );

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      await updateSelfProfile(accountRecord, {
        username,
        displayName,
        avatarPreset,
        emailNotifications,
      });
      setProfileMsg({
        type: 'ok',
        text: 'Perfil y preferencias actualizados correctamente.',
      });
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible guardar los cambios.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    setPasswordMsg(null);
    try {
      await changeUserPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPasswordMsg({
        type: 'ok',
        text: 'Contraseña actualizada correctamente.',
      });
    } catch (err) {
      setPasswordMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible actualizar la contraseña.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const createdDateText =
    accountRecord.createdAt && typeof accountRecord.createdAt.toDate === 'function'
      ? accountRecord.createdAt.toDate().toLocaleDateString('es-ES')
      : 'Registrada';

  return (
    <div className="space-y-8 min-w-0">
      {/* Información registral de la cuenta */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-5">
        <h2 className="font-serif text-2xl font-semibold text-ink">
          Datos de cuenta e identidad
        </h2>

        <dl className="divide-y divide-hairline border-t border-hairline text-sm">
          <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <dt className="text-ink-muted">Categoría de cuenta</dt>
            <dd className="sm:col-span-2 font-medium text-ink">
              {t.labels.accountCategories[accountRecord.accountCategory]}
            </dd>
          </div>
          <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <dt className="text-ink-muted">Estatus institucional</dt>
            <dd className="sm:col-span-2 text-ink">
              {accountRecord.institutionalStatusLabel || 'Sin ciudadanía asignada'}
            </dd>
          </div>
          <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <dt className="text-ink-muted">Correo de cuenta</dt>
            <dd className="sm:col-span-2 text-ink break-all">{accountRecord.email}</dd>
          </div>
          <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
            <dt className="text-ink-muted">Fecha de registro</dt>
            <dd className="sm:col-span-2 text-ink">{createdDateText}</dd>
          </div>
        </dl>
      </section>

      {/* Formulario de edición controlada */}
      <form
        onSubmit={handleSaveProfile}
        className="border border-hairline bg-surface p-4 sm:p-8 space-y-6"
      >
        <h2 className="font-serif text-2xl font-semibold text-ink">
          Preferencias e identificador de usuario
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium text-ink">Nombre de usuario *</span>
            <input
              type="text"
              required
              minLength={3}
              maxLength={40}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink font-mono text-sm"
            />
            <span className="text-xs text-ink-muted block">
              Entre 3 y 40 caracteres (letras, números, punto, guion o guion bajo).
            </span>
          </label>

          <div className="space-y-1.5 text-sm">
            <label className="block space-y-1.5">
              <span className="font-medium text-ink flex items-center gap-1.5">
                <span>Nombre completo / legal</span>
                {accountRecord.legalNameVerified && (
                  <Lock className="h-3.5 w-3.5 text-bronze" aria-hidden="true" />
                )}
              </span>
              <input
                type="text"
                required
                maxLength={120}
                disabled={accountRecord.legalNameVerified}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink disabled:bg-surface-muted disabled:text-ink-muted text-sm"
              />
            </label>
            {accountRecord.legalNameVerified ? (
              <p className="text-xs text-ink-muted">
                El nombre legal verificado no puede editarse directamente.{' '}
                <button
                  type="button"
                  onClick={() => onNavigate('/mi-espacio/mis-solicitudes')}
                  className="text-accent underline"
                >
                  Solicitar corrección administrativa
                </button>
              </p>
            ) : (
              <p className="text-xs text-ink-muted">
                Editable únicamente mientras la identidad legal no haya sido verificada oficialmente.
              </p>
            )}
          </div>
        </div>

        <div className="space-y-2.5">
          <p className="text-sm font-medium text-ink">
            Representación predefinida de perfil (sin carga de fotografías personales)
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {AVATAR_PRESET_OPTIONS.map((opt) => {
              const selected = avatarPreset === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAvatarPreset(opt.id)}
                  className={`p-3 border text-left flex items-center gap-3 transition-colors ${
                    selected
                      ? 'border-accent bg-surface-muted'
                      : 'border-hairline bg-surface hover:bg-surface-muted'
                  }`}
                >
                  <AvatarCrest preset={opt.id} size="sm" />
                  <span className="text-xs font-medium text-ink">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="flex items-center gap-3 text-sm text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={emailNotifications}
            onChange={(e) => setEmailNotifications(e.target.checked)}
            className="h-4 w-4 accent-accent"
          />
          <span>Recibir avisos administrativos sobre el estado de mis trámites</span>
        </label>

        {profileMsg && (
          <p
            className={`text-sm ${
              profileMsg.type === 'ok' ? 'text-accent font-medium' : 'text-danger'
            }`}
          >
            {profileMsg.text}
          </p>
        )}

        <button
          type="submit"
          disabled={savingProfile}
          className="px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
        >
          {savingProfile ? 'Guardando...' : 'Guardar perfil'}
        </button>
      </form>

      {/* Cambio de contraseña */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-4">
        <h2 className="font-serif text-2xl font-semibold text-ink">
          Seguridad y contraseña
        </h2>
        {!hasPasswordProvider ? (
          <p className="text-sm text-ink-muted leading-relaxed">
            Su cuenta inició sesión mediante proveedor federado de Google. La gestión de contraseña se realiza directamente en la configuración de seguridad de su cuenta Google.
          </p>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-4 max-w-md">
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-ink">Contraseña actual *</span>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 border border-hairline bg-canvas text-ink text-sm"
              />
            </label>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-ink">Nueva contraseña *</span>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 border border-hairline bg-canvas text-ink text-sm"
              />
            </label>
            {passwordMsg && (
              <p
                className={`text-sm ${
                  passwordMsg.type === 'ok' ? 'text-accent font-medium' : 'text-danger'
                }`}
              >
                {passwordMsg.text}
              </p>
            )}
            <button
              type="submit"
              disabled={savingPassword}
              className="px-5 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:bg-surface transition-colors disabled:opacity-60"
            >
              {savingPassword ? 'Actualizando...' : 'Actualizar contraseña'}
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
