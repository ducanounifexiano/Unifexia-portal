# Especificación de Seguridad — Portal Institucional Completo de Unifexia

## 1. Invariantes de Seguridad
1. **Aislamiento de cuentas vs. ciudadanía y administración:** Al registrarse en `/users/{uid}`, `accountCategory == "registered_user"`, `isCitizen == false`, `legalNameVerified == false`, `citizenRecordId == ""`, `allowedDocTiers == []`. Ningún usuario puede modificar esos campos.
2. **Nombre legal verificado inmutable para el usuario:** Si `legalNameVerified == true`, el propietario no puede cambiar `displayName` en `/users/{uid}`; únicamente puede solicitar una corrección mediante `/applications` de tipo `identity_correction`.
3. **RBAC granular por módulo:** El acceso administrativo en `/admins/{uid}` requiere `isActive == true` y permiso explícito en `modules[moduleKey]`. Solo un `super_admin` activo (o la cuenta raíz configurada explícitamente) puede modificar `/admins/{uid}`.
4. **Aislamiento documental y verificación sin PII:** Los documentos privados (`private_owner`, `citizen`, `political`, `royal`, `military`, `clergy`) están restringidos al propietario, ciudadanos aprobados o miembros con nivel autorizado; la verificación pública consulta únicamente `/documentVerifications/{folio}` (sin `ownerUid` ni datos personales).
5. **Bitácora inmutable:** `/auditLogs/{logId}` solo permite `create` por administradores activos con `createdAt == request.time`, prohibiendo `update` y `delete`.

## 2. Vectores de Prueba ("Dirty Dozen" — Sistema Completo)
Todos deben retornar `PERMISSION_DENIED`:
1. Usuario intenta crearse en `/users/{uid}` con `isCitizen: true` o `accountCategory: "approved_citizen"`.
2. Usuario verificado (`legalNameVerified: true`) intenta modificar su `displayName` directamente.
3. Usuario intenta autoasignarse entrada en `/admins/{uid}` o elevar `roleLevel` a `super_admin`.
4. Administrador del Periódico (`modules.newspaper == true`, `modules.applications == false`) intenta aprobar una solicitud en `/applications/{id}`.
5. Solicitante intenta actualizar `/applications/{id}` pasando directamente a `status: "approved"`.
6. Visitante anónimo intenta leer un documento con `accessTier: "private_owner"` o `"royal"`.
7. Visitante anónimo intenta listar `/documentVerifications` para enumerar todos los folios.
8. Usuario no propietario intenta leer `/users/{otroUid}` o listar `/users`.
9. Usuario intenta escribir o editar un registro de `/auditLogs/{id}`.
10. Administrador intenta eliminar un registro existente en `/auditLogs/{id}`.
11. Usuario intenta publicar un artículo directamente en `/newsArticles/{id}` o una ley en `/lawsAndDecrees/{id}` sin permiso de módulo.
12. Escritura con campo fantasma no declarado o cadena superior al límite definido en `firebase-blueprint.json`.
