// The cities agents can pick, with coordinates (so we do not need the geocoding API).
export const CITIES: Record<string, { lat: number; lon: number }> = {
  Brampton: { lat: 43.7315, lon: -79.7624 },
  Mississauga: { lat: 43.589, lon: -79.6441 },
  Toronto: { lat: 43.6532, lon: -79.3832 },
  Vaughan: { lat: 43.8361, lon: -79.4983 },
  Oakville: { lat: 43.4675, lon: -79.6877 },
  Milton: { lat: 43.5183, lon: -79.8774 },
};

export const CITY_NAMES = Object.keys(CITIES);
