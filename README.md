# LP Listas

App React para preparar listas de costos de proveedores y exportar a LP Computación.

## Arranque local

Usá Node.js 20.19+ o 22.12+. Ejecutá `npm ci` y `npm run dev`. Abrí la URL que imprime la terminal. `npm test` ejecuta los casos de precios, importación y formato LP.

## Firebase separado

1. Creá un proyecto nuevo en Firebase Console y registrá una aplicación web.
2. Creá Firestore en modo producción. En Authentication habilitá Correo electrónico/contraseña y creá tu usuario.
3. Configurá `firebase use --add` seleccionando ese proyecto. Publicá reglas e índices con `firebase deploy --only firestore --project ID_DEL_PROYECTO_NUEVO`. Podés instalar Firebase CLI o usar `npx firebase-tools`. Verificá el ID antes de publicar.
4. Si hace falta, agregá el dominio de LP Listas a Authentication → Configuración → Dominios autorizados.
5. En Firebase dentro de LP Listas, pegá el JSON público de la aplicación web con `apiKey`, `authDomain`, `projectId` y `appId`. Iniciá sesión y cargá la base desde Importar lista.

Cada usuario accede a su catálogo por UID. El modo local usa el almacenamiento del navegador. Para pasar al nuevo proyecto, volvé a cargar el Excel base con la sesión iniciada. Nunca pegues un archivo de cuenta de servicio en la app.

## Planillas

- Usá .xlsx o un Google Sheets público. Enlaces directos de otros sitios requieren que ese servidor permita la descarga desde el navegador. Las planillas privadas se pueden descargar como .xlsx desde la cuenta autorizada y subir como archivo.
- Para listas sin títulos reconocibles, elegí pestaña, fila de encabezados y mapeo. Elegí proveedor y moneda para un costo genérico.
- Una actualización reemplaza las coincidencias por proveedor, nombre, calidad y ubicación. Las filas ausentes del Excel nuevo conservan el último costo guardado. Si una fila dice sin stock, se guarda costo 0.
- Si hay costo en USD, se usa ese importe. Por debajo de $10.000 de costo en ARS, un módulo queda a $12.000. Desde $10.000 en ARS se aplica costo × 1,30. En USD se aplica costo × cotización de venta × 1,30. Para las otras categorías se aplica costo × 1,30 en ARS. Se redondea a centavos. El costo 0 da precio 0.
- Las cotizaciones de venta se cargan desde DolarApi. En Proveedores podés asignar oficial, blue, MEP, CCL, mayorista, cripto, tarjeta o un valor manual. Comercial Antártica empieza en oficial por su lista. La exportación pide resolver las cotizaciones faltantes.
- El Excel exportado usa `nombre | categoria | subcategoria | precio | img | calidades`. Cada modelo y calidad equivalente conserva el precio final en ARS más alto de los proveedores. Un modelo puede tener varias filas con igual nombre para que LP agrupe sus calidades.
