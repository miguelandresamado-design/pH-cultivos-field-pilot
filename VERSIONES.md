# Directorio de versiones · pH a la vista

Este archivo es el inventario oficial. Los directorios del piloto se organizan primero por país y después por usuario. Las carpetas antiguas de Colombia se conservan únicamente como redirecciones.

| País | Usuario | Ruta preparada | Cultivos | Fincas | Estado |
|---|---|---|---|---:|---|
| Colombia | Juan Pablo Rojas | piloto/colombia/juan-pablo-rojas/ | Café | 5 | 0.7.0 |
| Colombia | Juan Buitrago | piloto/colombia/juan-buitrago/ | Café | 5 | 0.7.0 |
| Colombia | Efraín Ospina | piloto/colombia/efrain-ospina/ | Café | 5 | 0.7.0 |
| Costa Rica | Jeudy Mora Robles | piloto/costa-rica/jeudy-mora/ | Café | 4 (precargadas) | 1.0.0 |
| Costa Rica | Robert Arrieta Cambronero | piloto/costa-rica/robert-arrieta/ | Banano | 3 (precargadas) | 1.0.0 |
| Honduras | Dania Oliva | piloto/app/?perfil=dania-oliva | Café | 5 | 1.0.0 |
| El Salvador | Mardoqueo Barrera | piloto/app/?perfil=mardoqueo-barrera-sv | Caña | 3 | 1.0.0 |
| El Salvador | Mardoqueo Barrera | piloto/app/?perfil=mardoqueo-barrera-gt | Café | 2 en Guatemala | 1.0.1 |
| Guatemala | Liliam Dubón | piloto/app/?perfil=liliam-dubon | Aguacate | 3 | 1.0.0 |
| Guatemala | Arturo Cruz | piloto/app/?perfil=arturo-cruz | Café | 5 | 1.0.0 |

## Costa Rica y Clúster Norte CAC

En `piloto/app/`, los catálogos se inicializan automáticamente por perfil. Costa Rica: cuatro fincas de café y tres de banano. El selector usa el país del técnico. Mardoqueo entra desde El Salvador para ambos cultivos; sus fincas de café mantienen Guatemala como ubicación. Clúster Norte: cinco fincas de café en Honduras, tres de caña en El Salvador, siete de café y tres de aguacate en Guatemala. Un registro de caña queda pendiente de confirmar país. Los catálogos públicos usan códigos y los perfiles conservan los nombres ya guardados en su dispositivo. No hay lotes, campañas ni mediciones de ejemplo para estos perfiles. La clave de nombres se entrega por separado.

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
