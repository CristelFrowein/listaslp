# LP Listas

App de uso interno para guardar costos de proveedores y preparar planillas para LP Computación.

## Arranque local

Usá Node.js 22.12 o posterior. Copiá `.env.example` a `.env.local` y completá los cuatro valores de la configuración pública de la app web de Firebase. Ejecutá `npm ci`, `npm test` y `npm run dev`.

## Firebase

1. Creá un proyecto separado para LP Listas y registrá una aplicación web.
2. Creá Firestore en modo producción. En Authentication, habilitá **Correo electrónico/contraseña** y creá el usuario desde la consola.
3. Publicá las reglas y los índices de este proyecto con `npx firebase-tools deploy --only firestore --project ID_DE_LP_LISTAS`.
4. Verificá en Authentication → Configuración → Dominios autorizados que estén los dominios donde uses LP Listas.

Ingresá con ese usuario. Los costos y cotizaciones configuradas por proveedor se guardan en Firestore y cada cuenta accede a sus propios datos. La base de referencia de LP Computación y las decisiones de coincidencia se guardan en ese navegador para la cuenta. Podés volver a importar la base de referencia desde el Excel.

Si el catálogo anterior estaba guardado en el navegador y seguís usando el mismo dominio, abrí **Mi cuenta → Copiar los costos de este navegador a mi catálogo** cuando el catálogo remoto sea nuevo. Si cambiás de dominio, volvé a importar las planillas de costos desde el nuevo sitio.

## GitHub y Vercel

Subí el código fuente a GitHub y elegí **Add New → Project** en Vercel para importar el repo. El proyecto usa Vite con `npx vite build` y salida en `dist`. Agregá las cuatro variables `VITE_FIREBASE_*` de `.env.example` en Vercel antes del primer deploy. Si las agregás después, volvé a desplegar. Usá los valores de la configuración web de Firebase. Las credenciales de tu usuario y cualquier cuenta de servicio quedan fuera del repo y de las variables de Vite.

Para una planilla pública de Google que exceda el límite de respuesta de Vercel, descargá el archivo y usá la carga de Excel.

## Cómo se calculan los precios

- En **Catálogo**, se guarda el costo de origen de cada proveedor y calidad. La columna **Precio +30%** usa costo × 1,30 para ARS y costo × cotización del proveedor × 1,30 para USD. Si la fila indica sin stock, el costo usado es 0. Si existen costo en USD y ARS, tiene prioridad el costo en USD.
- En **Proveedores**, podés usar dólar oficial, blue, MEP, CCL, mayorista, cripto, tarjeta o un valor manual. Si falta la cotización para un costo en USD, el precio queda pendiente hasta configurar o actualizar el dólar.
- En **Exportar módulos**, las calidades equivalentes conservan el mayor precio final. El Excel incluye todas las calidades y conserva un solo precio activo por modelo según la prioridad de exportación. Para módulos de costo ARS inferior a $10.000, el precio de exportación es $12.000 si tienen stock. Los precios del Excel se redondean hacia arriba a múltiplos de $5. Sus columnas son `nombre | categoria | subcategoria | precio | img | calidades`.
