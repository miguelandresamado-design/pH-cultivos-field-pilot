import { profiles, selectedProfile } from "./profiles.js";

const form = document.querySelector("#profile-form");
const headerLink = document.querySelector("#profile-link");
if (selectedProfile) {
  form.hidden = true;
  headerLink.hidden = false;
  document.querySelector("#profile-label").textContent = `${selectedProfile.country} · ${selectedProfile.crop}${selectedProfile.fieldCountry ? ` · Fincas en ${selectedProfile.fieldCountry}` : ""}`;
  document.querySelector("#bottomNav").hidden = false;
  import("./assets/js/app.js?v=1.0.1").catch(() => {
    document.querySelector("#app").textContent = "No se pudo iniciar este perfil. Vuelve a abrir la app con conexión.";
  });
} else {
  document.querySelector("#backButton").hidden = true;
  document.querySelector("#networkButton").hidden = true;
  const country = form.elements.country;
  const crop = form.elements.crop;
  const profile = form.elements.profile;
  const options = (select, values, placeholder) => select.replaceChildren(
    new Option(placeholder, ""), ...values.map(([value, label]) => new Option(label, value))
  );
  const matches = () => profiles.filter(item => item.country === country.value && item.crop === crop.value);
  function updateProfiles() {
    const available = matches();
    options(profile, available.map(item => [item.id,item.name]), "Selecciona tu perfil");
    if (available.length === 1) profile.value = available[0].id;
    profile.closest("label").hidden = available.length <= 1;
    profile.required = available.length > 1;
    form.querySelector("button").disabled = !profile.value;
  }
  function updateCrops() {
    const crops = [...new Set(profiles.filter(item => item.country === country.value).map(item => item.crop))];
    options(crop, crops.map(value => [value,value]), "Selecciona el cultivo");
    crop.disabled = !crops.length;
    if (crops.length === 1) crop.value = crops[0];
    updateProfiles();
  }
  const countries = [...new Set(profiles.map(item => item.country))];
  options(country, countries.map(value => [value,value]), "Selecciona el país");
  country.addEventListener("change", updateCrops);
  crop.addEventListener("change", updateProfiles);
  profile.addEventListener("change", () => { form.querySelector("button").disabled = !profile.value; });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (matches().some(item => item.id === profile.value)) {
      location.assign(`?perfil=${encodeURIComponent(profile.value)}`);
    }
  });
  updateCrops();
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(console.error);
