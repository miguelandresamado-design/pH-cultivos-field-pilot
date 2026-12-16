export const profiles = [
  { id: "juan-pablo-rojas", name: "Juan Pablo Rojas", country: "Colombia", crop: "Café", path: "../colombia/juan-pablo-rojas/" },
  { id: "juan-buitrago", name: "Juan Buitrago", country: "Colombia", crop: "Café", path: "../colombia/juan-buitrago/" },
  { id: "efrain-ospina", name: "Efraín Ospina", country: "Colombia", crop: "Café", path: "../colombia/efrain-ospina/" },
  { id: "jeudy-mora", name: "Jeudy Mora", country: "Costa Rica", crop: "Café", path: "../costa-rica/jeudy-mora/" },
  { id: "robert-arrieta", name: "Robert Arrieta", country: "Costa Rica", crop: "Banano", path: "../costa-rica/robert-arrieta/" }
];

export const selectedProfile = profiles.find(profile => profile.id === new URL(location.href).searchParams.get("perfil"));

export function profileFile(name) {
  if (!selectedProfile) throw new Error("Selecciona un perfil.");
  return new URL(selectedProfile.path + "config/" + name, import.meta.url);
}
