# Directorio de versiones · pH a la vista

Este archivo es el inventario oficial. Los directorios del piloto se organizan primero por país y después por usuario. Las carpetas antiguas de Colombia se conservan únicamente como redirecciones.

| País | Usuario | Ruta preparada | Cultivos | Fincas | Estado |
|---|---|---|---|---:|---|
| Colombia | Juan Pablo Rojas | piloto/colombia/juan-pablo-rojas/ | Café | 5 | 0.7.0 |
| Colombia | Juan Buitrago | piloto/colombia/juan-buitrago/ | Café | 5 | 0.7.0 |
| Colombia | Efraín Ospina | piloto/colombia/efrain-ospina/ | Café | 5 | 0.7.0 |
| Costa Rica | Jeudy Mora Robles | piloto/costa-rica/jeudy-mora/ | Café | 4 (catálogo local) | 0.8.0 |
| Costa Rica | Robert Arrieta Cambronero | piloto/costa-rica/robert-arrieta/ | Banano | 3 (catálogo local) | 0.8.0 |

## Costa Rica

Cada perfil carga su archivo JSON desde **Fincas → Cargar catálogo de fincas**. El archivo se entrega por separado y se procesa en el dispositivo. La app comienza sin lotes, campañas o mediciones de ejemplo. Los catálogos de fincas reales y el Excel de origen quedan fuera del repositorio. Las dos variantes comparten los mismos módulos y se distinguen por el perfil, el cultivo y el almacenamiento.

## Entrada unificada

Usa `piloto/app/` para seleccionar país, cultivo y, cuando haya varias asignaciones, el perfil. La app comparte los módulos y usa las configuraciones e identificadores de almacenamiento existentes. Los enlaces previos continúan disponibles. Elegir un perfil organiza los datos locales; no es un inicio de sesión.

## Convenciones

- Carpetas: minúsculas, sin tildes y separadas por guiones.
- Una sola rama main contiene la versión publicada.
- Las entregas estables se identifican con etiquetas de Git.
- No se crean ramas permanentes por país ni por usuario.
- Cada versión usa almacenamiento y caché independientes.
- Cada técnico puede agregar fincas y crear, editar o archivar sus lotes. Las nuevas fincas se guardan en el dispositivo y se incluyen en los respaldos.

## Seguridad

GitHub Pages es público. No se deben agregar contraseñas, llaves privadas, correos personales ni información sensible. La vista consolidada se entrega como paquete local separado para Miguel; no se publica en Pages. Su navegación es país → cultivo → finca, sin nombres de técnicos. No recibe registros automáticamente del piloto. La publicación privada requerirá control de acceso.
