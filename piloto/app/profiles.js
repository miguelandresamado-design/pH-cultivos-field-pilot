import { catalogs } from "./catalogs.js";

export const profiles = [
  { id: "juan-pablo-rojas", name: "Juan Pablo Rojas", country: "Colombia", crop: "Café", path: "../colombia/juan-pablo-rojas/" },
  { id: "juan-buitrago", name: "Juan Buitrago", country: "Colombia", crop: "Café", path: "../colombia/juan-buitrago/" },
  { id: "efrain-ospina", name: "Efraín Ospina", country: "Colombia", crop: "Café", path: "../colombia/efrain-ospina/" },
  { id: "jeudy-mora", name: "Jeudy Mora", country: "Costa Rica", crop: "Café", path: "../costa-rica/jeudy-mora/" },
  { id: "robert-arrieta", name: "Robert Arrieta", country: "Costa Rica", crop: "Banano", path: "../costa-rica/robert-arrieta/" },
  {"id": "dania-oliva", "name": "Dania Oliva", "country": "Honduras", "crop": "Café", "north": true, "countryId": "hn", "cropId": "coffee"},
  {"id": "mardoqueo-barrera-sv", "name": "Mardoqueo Barrera Alvarez", "country": "El Salvador", "crop": "Caña", "north": true, "countryId": "sv", "cropId": "sugarcane"},
  {"id": "mardoqueo-barrera-gt", "name": "Mardoqueo Barrera Alvarez", "country": "El Salvador", "fieldCountry": "Guatemala", "crop": "Café", "north": true, "countryId": "gt", "cropId": "coffee"},
  {"id": "liliam-dubon", "name": "Liliam Rocío Dubón Perdomo", "country": "Guatemala", "crop": "Aguacate", "north": true, "countryId": "gt", "cropId": "avocado"},
  {"id": "arturo-cruz", "name": "Arturo Cruz", "country": "Guatemala", "crop": "Café", "north": true, "countryId": "gt", "cropId": "coffee"}
];

export const selectedProfile = profiles.find(profile => profile.id === new URL(location.href).searchParams.get("perfil"));

export const profileCatalog = catalogs[selectedProfile?.id];
const codeById = new Map((profileCatalog || []).map(({id,name}) => [`local-farm-${id}`, name]));
export const catalogCode = id => codeById.get(id);

export function profileFile(name) {
  if (!selectedProfile) throw new Error("Selecciona un perfil.");
  if (selectedProfile.north) {
    if (name !== "agronomy.json") throw new Error("Archivo no disponible para este perfil.");
    return new URL("./norte-agronomy.json", import.meta.url);
  }
  return new URL(selectedProfile.path + "config/" + name, import.meta.url);
}
