export interface GeoLocationResult {
  lat: number | null;
  lng: number | null;
  address: string;
  accuracy?: number | null;
  source: 'gps' | 'wifi' | 'fallback';
  errorReason?: 'denied' | 'unavailable' | 'timeout' | 'unsupported' | 'out_of_india';
}

/**
 * Validates if coordinates lie within Indian geographical boundaries.
 * Latitude: 6.0° N to 37.5° N
 * Longitude: 68.0° E to 97.5° E
 * Prevents erroneous ISP IP hops (Russia, Morocco, Seychelles, Europe).
 */
export function isInsideIndia(lat: number, lng: number): boolean {
  return lat >= 6.0 && lat <= 37.5 && lng >= 68.0 && lng <= 97.5;
}

/**
 * Detect whether current client is running on a Laptop or Desktop PC.
 */
export function isLaptopOrDesktop(): boolean {
  if (typeof window === 'undefined') return false;
  const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
  return !isMobileUA;
}

/**
 * Check browser location permission state.
 */
export async function checkLocationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
  if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
    try {
      const res = await navigator.permissions.query({ name: 'geolocation' });
      return res.state;
    } catch {
      return 'prompt';
    }
  }
  return 'prompt';
}

/**
 * Reverse geocode coordinates using 100% Free, No-Key APIs:
 * 1. BigDataCloud Client Reverse Geocoding (Free, instant, CORS-friendly, accurate Indian localities & pincodes)
 * 2. OpenStreetMap (OSM) Nominatim (Free, open-source global road & landmark database)
 *
 * ZERO Google Maps API key required — zero billing, zero quota blockade.
 */
export async function reverseGeocodeFree(lat: number, lng: number): Promise<string> {
  let address = '';

  // Step 1: BigDataCloud Client API (100% Free, no API key needed, highly accurate for Indian addresses)
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`,
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);

    if (res.ok) {
      const data = await res.json();
      const parts = [
        data.locality || data.localityInfo?.administrative?.[3]?.name,
        data.city || data.localityInfo?.administrative?.[2]?.name,
        data.principalSubdivision || data.localityInfo?.administrative?.[1]?.name,
        data.postcode,
        data.countryName,
      ].filter(Boolean);

      if (parts.length > 0) {
        address = Array.from(new Set(parts)).join(', ');
      }
    }
  } catch (e) {
    console.warn('BigDataCloud reverse geocode error:', e);
  }

  // Step 2: OpenStreetMap Nominatim Fallback (100% Free open-source map community)
  if (!address) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json`,
        {
          signal: controller.signal,
          headers: { 'Accept-Language': 'en' },
        }
      );
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (data?.display_name) {
          address = data.display_name;
        }
      }
    } catch (e) {
      console.warn('Nominatim reverse geocode error:', e);
    }
  }

  return address || `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
}

/**
 * Capture accurate pin-point location for attendance.
 *
 * 1. Mobile Phone (Satellite GPS Hardware):
 *    Requests high-accuracy satellite GPS coordinates directly from the phone's GPS sensor.
 * 2. Strict India Boundary Validation:
 *    Automatically rejects any foreign coordinates (Russia, Morocco, etc.) caused by ISP IP reallocation.
 * 3. 100% Free Reverse Geocoding:
 *    Uses BigDataCloud & OpenStreetMap Nominatim with ZERO API keys and zero cost.
 */
export async function captureAccurateLocation(): Promise<GeoLocationResult> {
  let coords: { lat: number; lng: number; accuracy: number } | null = null;
  let detectedSource: 'gps' | 'wifi' | 'fallback' = 'fallback';
  let lastErrorCode: number | null = null;
  let outOfIndia = false;

  const getPosition = (options: PositionOptions) =>
    new Promise<GeolocationPosition>((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, options);
    });

  if (typeof navigator !== 'undefined' && navigator.geolocation) {
    // Attempt 1: High Accuracy (Direct satellite GPS on Mobile, fresh fix up to 15s old)
    try {
      const pos = await getPosition({
        enableHighAccuracy: true,
        timeout: 10000,
        maximumAge: 15000,
      });

      coords = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy || 9999,
      };
      detectedSource = pos.coords.accuracy && pos.coords.accuracy <= 50 ? 'gps' : 'wifi';
    } catch (err: any) {
      lastErrorCode = typeof err?.code === 'number' ? err.code : null;
      console.warn('High accuracy geolocation failed, attempting network triangulation:', err?.message);

      // Do not waste time retrying if user explicitly denied permission (code === 1)
      if (lastErrorCode !== 1) {
        // Attempt 2: Network / WiFi / Cell Tower triangulation (works indoors & battery-saver mode)
        try {
          const pos = await getPosition({
            enableHighAccuracy: false,
            timeout: 12000,
            maximumAge: 120000,
          });

          coords = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy || 9999,
          };
          detectedSource = 'wifi';
        } catch (err2: any) {
          lastErrorCode = typeof err2?.code === 'number' ? err2.code : lastErrorCode;
          console.warn('Standard geolocation unavailable, trying cached OS fix:', err2?.message);

          // Attempt 3: Last-known OS location (up to 10 min old) for indoor / low-battery phones
          if (lastErrorCode !== 1) {
            try {
              const pos = await getPosition({
                enableHighAccuracy: false,
                timeout: 8000,
                maximumAge: 600000,
              });

              coords = {
                lat: pos.coords.latitude,
                lng: pos.coords.longitude,
                accuracy: pos.coords.accuracy || 9999,
              };
              detectedSource = 'wifi';
            } catch (err3: any) {
              lastErrorCode = typeof err3?.code === 'number' ? err3.code : lastErrorCode;
              console.warn('Cached geolocation also unavailable:', err3?.message);
              coords = null;
            }
          }
        }
      }
    }
  } else {
    lastErrorCode = -1; // Geolocation API unsupported
  }

  // Strict India Boundary Sanity Check:
  // Foreign coordinates (e.g. Russia lat 55°, Morocco lat 31° lng -7°) from outdated ISP IP pools are strictly rejected!
  if (coords && !isInsideIndia(coords.lat, coords.lng)) {
    console.warn(`Erroneous foreign coordinates rejected [${coords.lat}, ${coords.lng}]. Discarding to prevent Russia/Morocco false readings.`);
    coords = null;
    outOfIndia = true;
  }

  // If real device coordinates were obtained and verified inside India:
  if (coords && typeof coords.lat === 'number' && typeof coords.lng === 'number') {
    const lat = coords.lat;
    const lng = coords.lng;
    const accuracy = Math.round(coords.accuracy);

    // Free Reverse Geocoding (BigDataCloud + OpenStreetMap)
    const address = await reverseGeocodeFree(lat, lng);

    // Format human-friendly accuracy badge
    const accuracyTag = accuracy <= 15 ? 'Pinpoint'
                      : accuracy <= 50 ? 'Precise'
                      : accuracy <= 200 ? 'Approximate'
                      : 'Broad';
    const formattedAddress = `${address} [${accuracyTag} ~${accuracy}m]`;

    return {
      lat,
      lng,
      address: formattedAddress,
      accuracy,
      source: detectedSource,
    };
  }

  // Clear, actionable fallback message indicating the actual reason location was unavailable
  if (outOfIndia) {
    return {
      lat: null,
      lng: null,
      address: 'Mobile Check-In (GPS Outside Service Region)',
      accuracy: null,
      source: 'fallback',
      errorReason: 'out_of_india',
    };
  }
  if (lastErrorCode === 1) {
    return {
      lat: null,
      lng: null,
      address: 'Mobile Check-In (Location Permission Denied)',
      accuracy: null,
      source: 'fallback',
      errorReason: 'denied',
    };
  }
  if (lastErrorCode === 2) {
    return {
      lat: null,
      lng: null,
      address: 'Mobile Check-In (Phone GPS / Location Off)',
      accuracy: null,
      source: 'fallback',
      errorReason: 'unavailable',
    };
  }
  if (lastErrorCode === 3) {
    return {
      lat: null,
      lng: null,
      address: 'Mobile Check-In (Weak GPS Signal / Timed Out)',
      accuracy: null,
      source: 'fallback',
      errorReason: 'timeout',
    };
  }

  return {
    lat: null,
    lng: null,
    address: 'Mobile Check-In (Location Not Supported)',
    accuracy: null,
    source: 'fallback',
    errorReason: 'unsupported',
  };
}
