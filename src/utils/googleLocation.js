let googleMapsPromise = null;

export function loadGoogleMaps() {
  if (typeof window === "undefined") return Promise.reject(new Error("Window is undefined"));
  if (window.google && window.google.maps) {
    return Promise.resolve();
  }
  if (googleMapsPromise) return googleMapsPromise;

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    // No Google API key — do not fail here. Caller will fallback to Nominatim reverse geocoding.
    console.warn("VITE_GOOGLE_MAPS_API_KEY is missing — Google Maps will not be loaded. Falling back to Nominatim for reverse geocoding.");
    return Promise.reject(new Error("Google Maps API key missing"));
  }

  googleMapsPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector("script[data-google-maps-loader='true']");
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", (e) => reject(e));
      return;
    }

    const script = document.createElement("script");
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.googleMapsLoader = "true";
    script.onload = () => resolve();
    script.onerror = (e) => reject(e);
    document.head.appendChild(script);
  });

  return googleMapsPromise;
}

/**
 * Initialize Google Places Autocomplete on an input element.
 * Calls onPlaceSelected(place) with the selected place object.
 */
export async function initPlacesAutocomplete(inputElement, onPlaceSelected) {
  try {
    await loadGoogleMaps();
    const autocomplete = new window.google.maps.places.Autocomplete(inputElement, {
      types: ["geocode"],
      fields: ["formatted_address", "geometry", "address_components"]
    });

    autocomplete.addListener("place_changed", () => {
      const place = autocomplete.getPlace();
      if (place && place.geometry) {
        onPlaceSelected(place);
      }
    });

    return autocomplete;
  } catch (err) {
    console.warn("Could not initialize Google Places Autocomplete:", err);
    return null;
  }
}

/**
 * Initialize a Google Map with a marker at the given lat/lng.
 * Returns the map object.
 */
export async function initGoogleMap(containerId, latitude, longitude) {
  try {
    await loadGoogleMaps();
    const mapDiv = document.getElementById(containerId);
    if (!mapDiv) return null;

    const map = new window.google.maps.Map(mapDiv, {
      zoom: 15,
      center: { lat: Number(latitude), lng: Number(longitude) },
      mapTypeControl: true,
      fullscreenControl: true
    });

    new window.google.maps.Marker({
      position: { lat: Number(latitude), lng: Number(longitude) },
      map: map,
      title: "Your Location"
    });

    return map;
  } catch (err) {
    console.warn("Could not initialize Google Map:", err);
    return null;
  }
}

/**
 * Geocode an address (forward geocoding) to get lat/lng.
 */
export async function geocodeAddress(address) {
  try {
    await loadGoogleMaps();
    return new Promise((resolve, reject) => {
      const geocoder = new window.google.maps.Geocoder();
      geocoder.geocode({ address }, (results, status) => {
        if (status === "OK" && results && results[0]) {
          const { lat, lng } = results[0].geometry.location;
          resolve({
            lat: lat(),
            lng: lng(),
            address: results[0].formatted_address
          });
        } else {
          reject(new Error("Geocoding failed: " + status));
        }
      });
    });
  } catch (err) {
    console.error("Geocoding error:", err);
    throw err;
  }
}

/**
 * Reverse geocode lat/lng → human-readable locationName using Google Maps Geocoder or Nominatim fallback.
 * Returns a string like "Area, City, State, Country".
 */
export async function reverseGeocodeLatLng(latitude, longitude) {
  // Try Google Maps first (if available). If it fails, fall back to Nominatim.
  try {
    await loadGoogleMaps();

    return await new Promise((resolve) => {
      const geocoder = new window.google.maps.Geocoder();
      const latlng = { lat: Number(latitude), lng: Number(longitude) };

      geocoder.geocode({ location: latlng }, (results, status) => {
        if (status === "OK" && results && results.length > 0) {
          const best = results[0];
          const formatted = best.formatted_address || "";
          const addr = best.address_components || [];

          const getPart = (types) => {
            const comp = addr.find((c) => types.every((t) => c.types.includes(t)));
            return comp ? comp.long_name : null;
          };

          const street =
            getPart(["route"]) ||
            getPart(["street_address"]) ||
            getPart(["premise"]) ||
            getPart(["sublocality_level_2"]);
          const area =
            getPart(["sublocality_level_1", "sublocality"]) ||
            getPart(["neighborhood"]) ||
            getPart(["locality"]);
          const city =
            getPart(["locality"]) ||
            getPart(["administrative_area_level_2"]);
          const state = getPart(["administrative_area_level_1"]);
          const country = getPart(["country"]);

          const parts = [street, area, city, state, country].filter(Boolean);
          const synthetic = parts.join(", ");

          let fallback = formatted;
          if (formatted) {
            const split = formatted.split(",").map((s) => s.trim());
            fallback = split.slice(0, 4).join(", ");
          }

          const locationName = synthetic || fallback || "Location near you";
          resolve(locationName);
        } else {
          console.error("Geocoder failed:", status, results);
          resolve("Location near you");
        }
      });
    });
  } catch (googleErr) {
    // Google failed to load or API key missing — fallback to Nominatim
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(
        latitude
      )}&lon=${encodeURIComponent(longitude)}&addressdetails=1`;
      const resp = await fetch(url, {
        headers: {
          "Accept": "application/json",
          "User-Agent": "FixItNowApp/1.0 (contact: support@fixitnow.com)"
        }
      });
      if (!resp.ok) throw new Error("Nominatim response not OK");
      const data = await resp.json();
      const display = data.display_name || null;
      if (display) {
        const short = display.split(",").map((s) => s.trim()).slice(0, 4).join(", ");
        return short || "Location near you";
      }
      return "Location near you";
    } catch (nomErr) {
      console.error("Nominatim fallback failed:", nomErr, "; original error:", googleErr);
      return "Location near you";
    }
  }
}
