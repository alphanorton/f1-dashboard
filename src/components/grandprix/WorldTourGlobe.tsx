import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { GrandPrixRace } from '@/models/grandPrix';
import { getFlagUrl } from '@/lib/flags';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import './world-tour.css';
import {
  buildVectorGlobeMesh,
  computeSeasonTourLegs,
  createEclipseHaloSprite,
  createGlowSprite,
  createStarfieldSprite,
  drawFastFiberRoutes,
  drawGrid,
  drawVectorGlobeLand,
  fetchCachedGlobeJson,
  formatDistanceKm,
  isCompactGlobeHardware,
  precomputeTourLegs,
  radians,
  radiansPerTurn,
  statusColors,
  statusLabels,
  worldPoint,
  type CameraState,
  type CircuitSummary,
  type CircuitsData,
  type GeographyData,
  type LocatedRace,
  type LocationData,
  type MarkerPosition,
} from './worldTour/geoMath';
import { RaceDetails } from './worldTour/RaceDetailsPanel';

export { NextRaceGlobe } from './worldTour/NextRaceGlobe';

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - (1 - c) * (1 - c) * (1 - c);
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

const INTRO_DURATION_MS = 2050;

function formatDistanceCompact(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return '0';
  if (km >= 100000) return `${Math.round(km / 1000)}k`;
  if (km >= 10000) return `${(km / 1000).toFixed(1)}k`;
  return Math.round(km).toLocaleString();
}

export function WorldTourGlobe({ races, season }: { races: GrandPrixRace[]; season: number }) {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  const cameraRef = useRef<CameraState & { offsetX: number; targetOffsetX: number }>({
    yaw: -0.22,
    pitch: 0.42,
    targetYaw: -0.22,
    targetPitch: 0.42,
    vx: 0,
    vy: 0,
    zoom: 1,
    targetZoom: 1,
    offsetX: 0,
    targetOffsetX: 0,
    focusPending: false,
    pauseUntil: 0,
    dragging: false,
  });

  const introStartRef = useRef<number | null>(null);
  const hudShownRef = useRef(false);
  const markerPositionsRef = useRef<MarkerPosition[]>([]);
  const draggingPointerRef = useRef<{
    pointerId: number;
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    lastT: number;
    yaw: number;
    pitch: number;
    moved: boolean;
  } | null>(null);
  const invalidateRef = useRef<() => void>(() => undefined);
  const resumeTimerRef = useRef<number | null>(null);
  const hoveredRoundRef = useRef<number | null>(null);
  const cardOpenRef = useRef(false);

  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [locations, setLocations] = useState<LocationData | null>(null);
  const [circuitSummaries, setCircuitSummaries] = useState<CircuitSummary[]>([]);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [selectedRound, setSelectedRound] = useState<number | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [showRoute, setShowRoute] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());
  const [hudVisible, setHudVisible] = useState<boolean>(() => isReducedMotionActive());
  const [hovered, setHovered] = useState<{ race: GrandPrixRace; x: number; y: number; stageWidth: number } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchActiveIndex, setSearchActiveIndex] = useState(0);

  cardOpenRef.current = cardOpen;
  hoveredRoundRef.current = hovered?.race.round ?? null;

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      fetchCachedGlobeJson<GeographyData>('/data/world-countries.geojson'),
      fetchCachedGlobeJson<LocationData>(`/data/world-tour-locations-${season}.json`).catch(() =>
        season !== 2026
          ? fetchCachedGlobeJson<LocationData>('/data/world-tour-locations-2026.json')
          : Promise.reject(new Error('Locations unavailable')),
      ),
      fetchCachedGlobeJson<CircuitsData>('/data/circuits.json'),
    ]).then(([worldResult, locationResult, circuitResult]) => {
      if (cancelled) return;
      const messages: string[] = [];
      if (worldResult.status === 'fulfilled') setGeography(worldResult.value);
      else messages.push('World outlines unavailable; displaying orbital sphere.');

      if (locationResult.status === 'fulfilled') setLocations(locationResult.value);
      else messages.push('Circuit coordinates could not be loaded.');

      if (circuitResult.status === 'fulfilled') setCircuitSummaries(circuitResult.value.circuits ?? []);

      setResourceError(messages.join(' '));
    });

    return () => {
      cancelled = true;
    };
  }, [season]);

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion((val) => {
      setReducedMotion(val);
      if (val) setHudVisible(true);
    });
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!searchContainerRef.current?.contains(event.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [searchOpen]);

  const locationLookup = useMemo(
    () => new Map((locations?.locations ?? []).map((item) => [item.calendarCircuit, item])),
    [locations],
  );
  const circuitLookup = useMemo(
    () => new Map(circuitSummaries.map((circuit) => [circuit.id, circuit])),
    [circuitSummaries],
  );

  const locatedRaces = useMemo<LocatedRace[]>(
    () =>
      races.map((race) => {
        const location = locationLookup.get(race.circuit) ?? null;
        return {
          race,
          location,
          circuit: location?.trackMapId ? circuitLookup.get(location.trackMapId) ?? null : null,
        };
      }),
    [races, locationLookup, circuitLookup],
  );

  const seasonTour = useMemo(() => computeSeasonTourLegs(locatedRaces), [locatedRaces]);

  // Precompute all lifted 3D route filament coordinates ONCE (zero trig per frame!)
  const precomputedLegs = useMemo(() => precomputeTourLegs(seasonTour.legs, 24), [seasonTour.legs]);

  // Build decimated 3D coastline vector mesh ONCE (zero ImageData rasterization!)
  const vectorMesh = useMemo(() => {
    if (!geography) return null;
    return buildVectorGlobeMesh(geography, isCompactGlobeHardware());
  }, [geography]);

  // Keep live render inputs in refs so the canvas animation loop NEVER tears down or re-bakes sprites mid-animation
  const vectorMeshRef = useRef(vectorMesh);
  const locatedRacesRef = useRef(locatedRaces);
  const precomputedLegsRef = useRef(precomputedLegs);
  const selectedRoundRef = useRef(selectedRound);
  const showRouteRef = useRef(showRoute);
  const autoRotateRef = useRef(autoRotate);
  const reducedMotionRef = useRef(reducedMotion);
  const landLoadedAtRef = useRef<number | null>(null);

  if (vectorMesh && !vectorMeshRef.current) landLoadedAtRef.current = null;
  vectorMeshRef.current = vectorMesh;
  locatedRacesRef.current = locatedRaces;
  precomputedLegsRef.current = precomputedLegs;
  selectedRoundRef.current = selectedRound;
  showRouteRef.current = showRoute;
  autoRotateRef.current = autoRotate;
  reducedMotionRef.current = reducedMotion;

  useEffect(() => {
    invalidateRef.current();
  }, [vectorMesh, locatedRaces, precomputedLegs, selectedRound, showRoute, autoRotate, reducedMotion]);

  const selectedItem = useMemo(
    () => locatedRaces.find((item) => item.race.round === selectedRound) ?? null,
    [locatedRaces, selectedRound],
  );

  const selectedLegContext = useMemo(() => {
    if (selectedRound === null) return undefined;
    const inbound = seasonTour.legs.find((leg) => leg.toRound === selectedRound);
    const outbound = seasonTour.legs.find((leg) => leg.fromRound === selectedRound);
    return {
      prevRound: inbound?.fromRound,
      prevCountry: inbound?.from.race.country,
      prevDistanceKm: inbound?.distanceKm,
      nextRound: outbound?.toRound,
      nextCountry: outbound?.to.race.country,
      nextDistanceKm: outbound?.distanceKm,
    };
  }, [seasonTour.legs, selectedRound]);

  const regionMix = useMemo(() => {
    const totals = { europe: 0, asiaPacific: 0, americas: 0, middleEast: 0 };
    let mapped = 0;
    locatedRaces.forEach(({ location }) => {
      if (!location) return;
      mapped += 1;
      const { latitude: lat, longitude: lon } = location;
      if (lon < -20) totals.americas += 1;
      else if (lon >= -12 && lon <= 52 && lat >= 34) totals.europe += 1;
      else if (lon >= 34 && lon <= 65 && lat >= 12 && lat < 34) totals.middleEast += 1;
      else totals.asiaPacific += 1;
    });
    const denom = Math.max(1, mapped);
    return [
      { key: 'europe', label: 'Europe', pct: Math.round((totals.europe / denom) * 100), color: '#ff8a5b' },
      { key: 'asia', label: 'Asia-Pacific', pct: Math.round((totals.asiaPacific / denom) * 100), color: '#ffc08a' },
      { key: 'americas', label: 'Americas', pct: Math.round((totals.americas / denom) * 100), color: '#e14228' },
      { key: 'me', label: 'Middle East', pct: Math.round((totals.middleEast / denom) * 100), color: '#f5b076' },
    ];
  }, [locatedRaces]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = !q
      ? locatedRaces
      : locatedRaces.filter(({ race }) => {
          return (
            race.name.toLowerCase().includes(q) ||
            race.circuit.toLowerCase().includes(q) ||
            race.country.toLowerCase().includes(q) ||
            race.locality.toLowerCase().includes(q) ||
            `r${String(race.round).padStart(2, '0')}`.includes(q) ||
            `round ${race.round}`.includes(q)
          );
        });
    return list.slice(0, 8);
  }, [locatedRaces, searchQuery]);

  useEffect(() => {
    setSearchActiveIndex(0);
  }, [searchQuery]);

  const scheduleResume = useCallback(() => {
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    if (reducedMotion || !autoRotate) return;
    resumeTimerRef.current = window.setTimeout(() => invalidateRef.current(), 6000);
  }, [reducedMotion, autoRotate]);

  const focusCameraOnRace = useCallback(
    (race: GrandPrixRace, zoomIn: boolean) => {
      const coordinate = locationLookup.get(race.circuit);
      const camera = cameraRef.current;
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 1024;
      camera.vx = 0;
      camera.vy = 0;
      camera.pauseUntil = performance.now() + 9000;
      if (coordinate) {
        camera.targetYaw = -coordinate.longitude * radians;
        camera.targetPitch = Math.max(-1.05, Math.min(1.05, coordinate.latitude * radians));
      }
      camera.targetZoom = zoomIn ? (isDesktop ? 1.44 : 0.96) : 1;
      camera.targetOffsetX = zoomIn && isDesktop ? -155 : 0;
      camera.focusPending = !reducedMotion;
      if (reducedMotion) {
        camera.yaw = camera.targetYaw;
        camera.pitch = camera.targetPitch;
        camera.zoom = camera.targetZoom;
        camera.offsetX = camera.targetOffsetX;
      }
      invalidateRef.current();
      scheduleResume();
    },
    [locationLookup, reducedMotion, scheduleResume],
  );

  const selectRace = useCallback(
    (race: GrandPrixRace, openDetails = true) => {
      setSelectedRound(race.round);
      setCardOpen(openDetails);
      setHovered(null);
      setSearchOpen(false);
      focusCameraOnRace(race, openDetails);
    },
    [focusCameraOnRace],
  );

  const closeCard = useCallback(() => {
    setCardOpen(false);
    const camera = cameraRef.current;
    camera.targetZoom = 1;
    camera.targetOffsetX = 0;
    camera.focusPending = !reducedMotion;
    camera.pauseUntil = performance.now() + 2400;
    if (reducedMotion) {
      camera.zoom = 1;
      camera.offsetX = 0;
    }
    invalidateRef.current();
    scheduleResume();
  }, [reducedMotion, scheduleResume]);

  const stepRound = useCallback(
    (delta: -1 | 1) => {
      if (locatedRaces.length === 0) return;
      const currentIndex = locatedRaces.findIndex((item) => item.race.round === selectedRound);
      const nextIndex = currentIndex === -1 ? 0 : (currentIndex + delta + locatedRaces.length) % locatedRaces.length;
      selectRace(locatedRaces[nextIndex].race, true);
    },
    [locatedRaces, selectedRound, selectRace],
  );

  const replayIntro = useCallback(() => {
    setCardOpen(false);
    setSelectedRound(null);
    setHovered(null);
    const camera = cameraRef.current;
    camera.vx = 0;
    camera.vy = 0;
    camera.yaw = -0.26;
    camera.pitch = 0.44;
    camera.targetYaw = -0.26;
    camera.targetPitch = 0.44;
    camera.zoom = 1;
    camera.targetZoom = 1;
    camera.offsetX = 0;
    camera.targetOffsetX = 0;
    camera.focusPending = false;
    camera.pauseUntil = performance.now() + INTRO_DURATION_MS + 1200;
    introStartRef.current = null;
    hudShownRef.current = false;
    setHudVisible(reducedMotion);
    invalidateRef.current();
  }, [reducedMotion]);

  const resetCamera = useCallback(() => {
    setCardOpen(false);
    setHovered(null);
    const camera = cameraRef.current;
    camera.vx = 0;
    camera.vy = 0;
    camera.targetYaw = -0.22;
    camera.targetPitch = 0.42;
    camera.targetZoom = 1;
    camera.targetOffsetX = 0;
    camera.focusPending = !reducedMotion;
    if (reducedMotion) {
      camera.yaw = camera.targetYaw;
      camera.pitch = camera.targetPitch;
      camera.zoom = 1;
      camera.offsetX = 0;
    }
    camera.pauseUntil = performance.now() + 2400;
    invalidateRef.current();
    scheduleResume();
  }, [reducedMotion, scheduleResume]);

  const changeZoom = useCallback(
    (amount: number) => {
      const camera = cameraRef.current;
      camera.targetZoom = Math.max(0.78, Math.min(2.15, camera.targetZoom + amount));
      camera.pauseUntil = performance.now() + 6000;
      invalidateRef.current();
      scheduleResume();
    },
    [scheduleResume],
  );

  // Ultra-Lightweight 60fps Vector Globe + Pre-Baked Sprite Loop (mounts ONCE, zero mid-animation restarts!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) {
      setResourceError('Canvas drawing is unavailable in this browser.');
      return;
    }

    let frame = 0;
    let lastTime = 0;
    let disposed = false;
    const compact = isCompactGlobeHardware();
    const haloResScale = compact ? 0.68 : 0.9;

    // Bake reusable radial glow sprites ONCE (zero createRadialGradient per frame!)
    const packetSprite = createGlowSprite(24, 'rgba(255, 224, 185, 0.92)', 'rgba(255, 102, 54, 0.42)');
    const focusPacketSprite = createGlowSprite(32, 'rgba(255, 250, 224, 1)', 'rgba(255, 108, 48, 0.65)');
    const nodeWarmSprite = createGlowSprite(32, 'rgba(255, 200, 152, 0.72)', 'rgba(225, 48, 28, 0.25)');
    const nodeActiveSprite = createGlowSprite(48, 'rgba(255, 240, 204, 0.96)', 'rgba(255, 86, 44, 0.56)');

    // Pre-bake 1x128 vertical shadow strips ONCE (desktop stays untouched; mobile uses softer fade for clarity)
    const makeShadowStrip = (stops: Array<[number, string]>) => {
      const c = document.createElement('canvas');
      c.width = 1;
      c.height = 128;
      const sctx = c.getContext('2d');
      if (sctx) {
        const grad = sctx.createLinearGradient(0, 0, 0, 128);
        stops.forEach(([pos, col]) => grad.addColorStop(pos, col));
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, 1, 128);
      }
      return c;
    };
    const bottomShadowStrip = makeShadowStrip([
      [0, 'rgba(2, 2, 3, 0)'],
      [0.42, 'rgba(2, 2, 3, 0.55)'],
      [0.75, 'rgba(2, 2, 3, 0.90)'],
      [1, 'rgba(2, 2, 3, 1)'],
    ]);
    const mobileShadowStrip = makeShadowStrip([
      [0, 'rgba(8, 6, 12, 0)'],
      [0.45, 'rgba(8, 6, 12, 0.34)'],
      [0.78, 'rgba(6, 4, 10, 0.62)'],
      [1, 'rgba(4, 3, 6, 0.80)'],
    ]);
    let mobileShiftY = 0;

    let haloSprite: ReturnType<typeof createEclipseHaloSprite> | null = null;
    let haloBaseRadius = 0;
    let starSprite: { canvas: HTMLCanvasElement; w: number; h: number } | null = null;

    const draw = (now: number) => {
      if (disposed || document.hidden) {
        frame = 0;
        return;
      }
      // Native VSync pacing (no artificial frame-skipping threshold that causes micro-stutter)
      const dtMs = lastTime ? Math.min(48, now - lastTime) : 16.67;
      lastTime = now;

      const reducedMotionNow = reducedMotionRef.current;
      const vectorMeshNow = vectorMeshRef.current;
      const locatedRacesNow = locatedRacesRef.current;
      const precomputedLegsNow = precomputedLegsRef.current;
      const selectedRoundNow = selectedRoundRef.current;
      const showRouteNow = showRouteRef.current;
      const autoRotateNow = autoRotateRef.current;

      if (introStartRef.current === null) introStartRef.current = now;
      const introElapsed = reducedMotionNow ? INTRO_DURATION_MS : Math.max(0, now - introStartRef.current);

      const riseT = reducedMotionNow ? 1 : easeOutCubic(Math.min(1, introElapsed / 1200));
      const scaleT = reducedMotionNow ? 1 : easeInOutCubic(Math.min(1, Math.max(0, (introElapsed - 120) / 1300)));
      const routeIntroT = reducedMotionNow ? 1 : easeOutCubic(Math.min(1, Math.max(0, (introElapsed - 750) / 1150)));
      const markerAlphaT = reducedMotionNow ? 1 : easeOutCubic(Math.min(1, Math.max(0, (introElapsed - 900) / 680)));
      const bloomBoost = reducedMotionNow ? 0 : Math.pow(1 - Math.min(1, introElapsed / 1450), 1.55);

      if (!hudShownRef.current && introElapsed >= 1250) {
        hudShownRef.current = true;
        setHudVisible(true);
      }

      const camera = cameraRef.current;
      const width = canvas.clientWidth || 360;
      const height = canvas.clientHeight || 520;
      const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.25 : 2);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      // Cached rich deep-space white starfield (ignore tiny mobile address-bar jitter)
      if (!starSprite || Math.abs(starSprite.w - width) > 24 || Math.abs(starSprite.h - height) > 24) {
        starSprite = { canvas: createStarfieldSprite(width, height, compact), w: width, h: height };
      }
      context.drawImage(starSprite.canvas, 0, 0, width, height);

      // Smooth frame-rate-independent damped camera focus / zoom / offset
      const damp = 1 - Math.pow(0.89, dtMs / 16.67);
      if (camera.focusPending) {
        let yawDelta = camera.targetYaw - camera.yaw;
        yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
        camera.yaw += yawDelta * damp;
        camera.pitch += (camera.targetPitch - camera.pitch) * damp;
        if (Math.abs(yawDelta) < 0.002 && Math.abs(camera.targetPitch - camera.pitch) < 0.002) {
          camera.yaw = camera.targetYaw;
          camera.pitch = camera.targetPitch;
          camera.focusPending = false;
        }
      } else if (!camera.dragging && (Math.abs(camera.vx) > 0.0002 || Math.abs(camera.vy) > 0.0002)) {
        const frameScale = dtMs / 16.67;
        camera.yaw += camera.vx * frameScale;
        camera.pitch = Math.max(-1.15, Math.min(1.15, camera.pitch + camera.vy * frameScale));
        camera.targetYaw = camera.yaw;
        camera.targetPitch = camera.pitch;
        const frictionX = Math.pow(0.92, frameScale);
        const frictionY = Math.pow(0.9, frameScale);
        camera.vx *= frictionX;
        camera.vy *= frictionY;
        if (Math.abs(camera.vx) <= 0.0002) camera.vx = 0;
        if (Math.abs(camera.vy) <= 0.0002) camera.vy = 0;
      }

      camera.zoom += (camera.targetZoom - camera.zoom) * (1 - Math.pow(0.88, dtMs / 16.67));
      if (Math.abs(camera.targetZoom - camera.zoom) < 0.001) camera.zoom = camera.targetZoom;

      camera.offsetX += (camera.targetOffsetX - camera.offsetX) * damp;
      if (Math.abs(camera.targetOffsetX - camera.offsetX) < 0.5) camera.offsetX = camera.targetOffsetX;

      const shouldAutoSpin =
        !reducedMotionNow &&
        autoRotateNow &&
        !camera.focusPending &&
        !camera.dragging &&
        !cardOpenRef.current &&
        introElapsed > 1200 &&
        Math.abs(camera.vx) < 0.0004 &&
        now >= camera.pauseUntil;
      if (shouldAutoSpin) {
        camera.yaw += (dtMs / 1000) * 0.05;
        camera.targetYaw = camera.yaw;
      }

      const isMobileView = width < 1024;
      const targetMobileShiftY = cardOpenRef.current && isMobileView ? -height * 0.145 : 0;
      mobileShiftY += (targetMobileShiftY - mobileShiftY) * damp;
      if (Math.abs(targetMobileShiftY - mobileShiftY) < 0.4) mobileShiftY = targetMobileShiftY;

      const baseRadius = Math.max(128, Math.min(width * 0.36, height * 0.42));
      const introScale = 1 + (1 - scaleT) * 0.34;
      const radius = baseRadius * camera.zoom * introScale;
      const cx = width / 2 + camera.offsetX * (width >= 1024 ? 1 : 0);
      const finalCy = height * 0.50 + mobileShiftY;
      const riseStartCy = height + radius * 0.28;
      const cy = riseStartCy + (finalCy - riseStartCy) * riseT;

      // Bake eclipse halo sprite ONCE at the actual viewport baseRadius (zero wasted 220px bake!)
      if (!haloSprite || Math.abs(haloBaseRadius - baseRadius) > 28) {
        haloSprite = createEclipseHaloSprite(baseRadius, haloResScale);
        haloBaseRadius = baseRadius;
      }

      // 1) Planet disc (desktop stays pitch-black #030305; mobile lifts slightly for outdoor readability)
      context.save();
      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.fillStyle = isMobileView ? '#0f0b15' : '#030305';
      context.fill();
      context.clip();

      let landFading = false;
      if (vectorMeshNow) {
        if (landLoadedAtRef.current === null) landLoadedAtRef.current = now;
        const landAlpha = reducedMotionNow ? 1 : Math.min(1, (now - landLoadedAtRef.current) / 360);
        if (landAlpha < 1) landFading = true;
        context.globalAlpha = landAlpha;
        drawVectorGlobeLand(context, vectorMeshNow, camera, cx, cy, radius, isMobileView);
        context.globalAlpha = (isMobileView ? 0.34 : 0.22) * landAlpha;
      } else {
        context.globalAlpha = isMobileView ? 0.24 : 0.16;
      }
      drawGrid(context, camera, cx, cy, radius);

      // Cached 1x128 vertical terminator fade strip (softer on mobile so southern circuits stay visible)
      context.globalAlpha = 1;
      context.drawImage(
        isMobileView ? mobileShadowStrip : bottomShadowStrip,
        cx - radius,
        cy - radius * 0.16,
        radius * 2,
        radius * 1.2,
      );
      context.restore();

      // 2) Stamp pre-baked photographic multi-layer eclipse horizon plume + geometric offset crescent
      const haloScale = radius / haloSprite.radius;
      context.save();
      context.globalAlpha = Math.min(1, (isMobileView ? 1 : 0.94) + bloomBoost * 0.18);
      context.drawImage(
        haloSprite.canvas,
        cx - haloSprite.cx * haloScale,
        cy - haloSprite.cy * haloScale,
        haloSprite.width * haloScale,
        haloSprite.height * haloScale,
      );
      context.restore();

      // 3) Ultra-fast batched great-circle fiber routes & sprite light packets
      if (showRouteNow && routeIntroT > 0.01 && precomputedLegsNow.length > 0) {
        drawFastFiberRoutes(
          context,
          precomputedLegsNow,
          selectedRoundNow,
          hoveredRoundRef.current,
          camera,
          cx,
          cy,
          radius,
          now,
          routeIntroT,
          reducedMotionNow,
          packetSprite,
          focusPacketSprite,
        );
      }

      // 4) Circuit node beacons stamped via pre-baked radial sprites
      const markerPositions: MarkerPosition[] = [];
      if (markerAlphaT > 0.02) {
        for (let i = 0; i < locatedRacesNow.length; i += 1) {
          const { race, location } = locatedRacesNow[i];
          if (!location) continue;
          const point = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
          if (point.depth <= 0.02) continue;
          markerPositions.push({
            race,
            x: point.x,
            y: point.y,
            depth: point.depth,
            radius: race.round === selectedRoundNow ? 9 : 6,
          });
        }

        markerPositions.sort((a, b) => {
          if (a.race.round === selectedRoundNow) return 1;
          if (b.race.round === selectedRoundNow) return -1;
          return a.depth - b.depth;
        });
        markerPositionsRef.current = markerPositions;

        let activeAnchor = { x: 0, y: 0, visible: false };
        const pulsePhase = reducedMotionNow ? 0 : (now % 1900) / 1900;

        context.save();
        context.globalAlpha = markerAlphaT;

        for (let i = 0; i < markerPositions.length; i += 1) {
          const marker = markerPositions[i];
          const active = marker.race.round === selectedRoundNow;
          const isNext = marker.race.status === 'next';
          const isHovered = hoveredRoundRef.current === marker.race.round;
          const color = statusColors[marker.race.status];

          const sprite = active || isHovered ? nodeActiveSprite : nodeWarmSprite;
          const half = active ? 20 : isHovered || isNext ? 15 : 10;
          context.drawImage(sprite, marker.x - half, marker.y - half, half * 2, half * 2);

          if (!reducedMotionNow && (active || isNext)) {
            const ringR = 5 + pulsePhase * (active ? 20 : 14);
            context.beginPath();
            context.arc(marker.x, marker.y, ringR, 0, radiansPerTurn);
            context.strokeStyle = active
              ? `rgba(255, 134, 88, ${(1 - pulsePhase) * 0.72})`
              : `rgba(255, 86, 72, ${(1 - pulsePhase) * 0.45})`;
            context.lineWidth = 1.2;
            context.stroke();
          }

          if (marker.race.isSprint) {
            const d = active ? 8.5 : 6;
            context.beginPath();
            context.moveTo(marker.x, marker.y - d);
            context.lineTo(marker.x + d, marker.y);
            context.lineTo(marker.x, marker.y + d);
            context.lineTo(marker.x - d, marker.y);
            context.closePath();
            context.strokeStyle = 'rgba(251, 191, 36, 0.72)';
            context.lineWidth = 0.9;
            context.stroke();
          }

          context.beginPath();
          const dotBoost = isMobileView ? 0.7 : 0;
          context.arc(
            marker.x,
            marker.y,
            (active ? 4.2 : isHovered ? 3.6 : isNext ? 3.2 : 2.3) + dotBoost,
            0,
            radiansPerTurn,
          );
          context.fillStyle = active ? '#fff6dc' : isHovered ? '#ffd4b8' : color;
          context.fill();

          if (active) activeAnchor = { x: marker.x, y: marker.y, visible: true };
        }

        context.restore();

        // 5) Clean hairline leader line connecting active globe pin to desktop floating card
        if (cardOpenRef.current && activeAnchor.visible && width >= 1024) {
          const cardLeftX = width - 356;
          const cardMidY = Math.max(180, Math.min(height - 190, height * 0.44));
          if (activeAnchor.x < cardLeftX - 18) {
            const elbowX = activeAnchor.x + (cardLeftX - activeAnchor.x) * 0.56;
            context.save();
            context.beginPath();
            context.moveTo(activeAnchor.x + 8, activeAnchor.y);
            context.lineTo(elbowX, activeAnchor.y);
            context.lineTo(cardLeftX, cardMidY);
            context.strokeStyle = 'rgba(255, 168, 128, 0.62)';
            context.lineWidth = 1;
            context.stroke();

            context.beginPath();
            context.arc(cardLeftX, cardMidY, 2.5, 0, radiansPerTurn);
            context.fillStyle = 'rgba(255, 206, 168, 0.92)';
            context.fill();
            context.restore();
          }
        }
      }

      const introRunning = !reducedMotionNow && introElapsed < INTRO_DURATION_MS + 100;
      const hasInertia = Math.abs(camera.vx) > 0.0002 || Math.abs(camera.vy) > 0.0002;
      const offsetMoving = Math.abs(camera.targetOffsetX - camera.offsetX) > 0.5;
      const mobileShiftMoving = Math.abs(targetMobileShiftY - mobileShiftY) > 0.4;
      const hasAmbient =
        !reducedMotionNow &&
        (autoRotateNow ||
          showRouteNow ||
          markerPositions.some((m) => m.race.round === selectedRoundNow || m.race.status === 'next'));
      const moving =
        introRunning ||
        landFading ||
        camera.focusPending ||
        hasInertia ||
        offsetMoving ||
        mobileShiftMoving ||
        Math.abs(camera.targetZoom - camera.zoom) > 0.001 ||
        hasAmbient;
      if (moving) frame = window.requestAnimationFrame(draw);
      else frame = 0;
    };

    const invalidate = () => {
      if (!disposed && !frame && !document.hidden) frame = window.requestAnimationFrame(draw);
    };
    const onVisibility = () => {
      if (!document.hidden) invalidate();
    };
    invalidateRef.current = invalidate;
    document.addEventListener('visibilitychange', onVisibility);
    invalidate();
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onVisibility);
      if (invalidateRef.current === invalidate) invalidateRef.current = () => undefined;
    };
  }, []);

  useEffect(
    () => () => {
      if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const camera = cameraRef.current;
      camera.targetZoom = Math.max(0.78, Math.min(2.15, camera.targetZoom + (event.deltaY < 0 ? 0.12 : -0.12)));
      camera.pauseUntil = performance.now() + 6000;
      invalidateRef.current();
      scheduleResume();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scheduleResume]);

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const camera = cameraRef.current;
    camera.vx = 0;
    camera.vy = 0;
    draggingPointerRef.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      lastT: performance.now(),
      yaw: camera.yaw,
      pitch: camera.pitch,
      moved: false,
    };
    camera.dragging = true;
    camera.pauseUntil = performance.now() + 6500;
    event.currentTarget.setPointerCapture(event.pointerId);
    invalidateRef.current();
    scheduleResume();
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = event.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const drag = draggingPointerRef.current;
    if (drag && drag.pointerId === event.pointerId) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      const camera = cameraRef.current;
      const scale = Math.max(160, Math.min(rect.width, rect.height) * 0.44) * camera.zoom;
      const now = performance.now();
      const dt = Math.max(8, now - drag.lastT);
      const stepDx = event.clientX - drag.lastX;
      const stepDy = event.clientY - drag.lastY;
      camera.vx = Math.max(-0.08, Math.min(0.08, (stepDx / scale) * (16 / dt)));
      camera.vy = Math.max(-0.06, Math.min(0.06, (stepDy / scale) * (16 / dt)));
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.lastT = now;

      camera.yaw = drag.yaw + dx / scale;
      camera.targetYaw = camera.yaw;
      camera.pitch = Math.max(-1.15, Math.min(1.15, drag.pitch + dy / scale));
      camera.targetPitch = camera.pitch;
      camera.focusPending = false;
      setHovered(null);
      invalidateRef.current();
      return;
    }

    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    const marker = markerPositionsRef.current
      .map((point) => ({ point, distance: Math.hypot(point.x - x, point.y - y) }))
      .filter(({ point, distance }) => distance <= Math.max(16, point.radius + 9))
      .sort((a, b) => a.distance - b.distance)[0]?.point;
    canvas.style.cursor = marker ? 'pointer' : 'grab';
    if (marker?.race.round !== hoveredRoundRef.current) {
      setHovered(marker ? { race: marker.race, x, y, stageWidth: rect.width } : null);
      invalidateRef.current();
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = draggingPointerRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    cameraRef.current.dragging = false;
    draggingPointerRef.current = null;
    if (!drag.moved) {
      cameraRef.current.vx = 0;
      cameraRef.current.vy = 0;
      const canvas = event.currentTarget;
      const rect = canvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const marker = markerPositionsRef.current
        .map((point) => ({ point, distance: Math.hypot(point.x - x, point.y - y) }))
        .filter(({ point, distance }) => distance <= Math.max(19, point.radius + 10))
        .sort((a, b) => a.distance - b.distance)[0]?.point;
      if (marker) {
        selectRace(marker.race, true);
      } else if (cardOpen) {
        closeCard();
      }
    }
    invalidateRef.current();
  };

  const handlePointerCancel = () => {
    draggingPointerRef.current = null;
    cameraRef.current.dragging = false;
    cameraRef.current.vx = 0;
    cameraRef.current.vy = 0;
    invalidateRef.current();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
    if (event.key === '/') {
      event.preventDefault();
      searchInputRef.current?.focus();
      setSearchOpen(true);
    } else if (event.key === 'Escape') {
      if (searchOpen) setSearchOpen(false);
      else if (cardOpen) closeCard();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepRound(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepRound(1);
    }
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setSearchOpen(true);
      setSearchActiveIndex((prev) => Math.min(searchResults.length - 1, prev + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setSearchActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (event.key === 'Enter' && searchResults[searchActiveIndex]) {
      event.preventDefault();
      selectRace(searchResults[searchActiveIndex].race, true);
    } else if (event.key === 'Escape') {
      setSearchOpen(false);
      event.currentTarget.blur();
    }
  };

  const onExplore = (id: string) => navigate(`/track-map?circuit=${encodeURIComponent(id)}`);
  const onViewTyres = (round: number) => navigate(`/tyres?round=${round}`);

  const hasPrev = locatedRaces.length > 1;
  const hasNext = locatedRaces.length > 1;
  const hudClass = `wt-hud-layer ${hudVisible ? 'wt-hud-visible' : 'wt-hud-hidden'}`;

  const activeCalloutRace =
    selectedItem?.race ??
    races.find((r) => r.status === 'next') ??
    races[0] ??
    null;

  const hoveredLegKm = hovered
    ? seasonTour.legs.find((l) => l.toRound === hovered.race.round)?.distanceKm ??
      seasonTour.legs.find((l) => l.fromRound === hovered.race.round)?.distanceKm
    : undefined;

  return (
    <section
      aria-label={`${season} F1 World Tour`}
      tabIndex={-1}
      onKeyDown={handleKeyDown}
      className="wt-stage relative h-[520px] w-full overflow-hidden rounded-2xl border border-white/[0.08] sm:h-[640px] xl:h-[720px] focus:outline-none"
    >
      <canvas
        ref={canvasRef}
        aria-label={`Interactive ${season} F1 World Tour globe. Drag to rotate, scroll to zoom, and click any glowing circuit beacon.`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={() => {
          setHovered(null);
          invalidateRef.current();
        }}
        className="absolute inset-0 h-full w-full cursor-grab touch-none"
      />

      {/* Editorial Top-Left Title */}
      <div className="pointer-events-none absolute left-5 top-5 z-20 sm:left-7 sm:top-6">
        <h2 className="text-[19px] font-bold leading-[1.06] tracking-[-0.02em] text-white sm:text-[23px]">
          F1 World Tour
        </h2>
        <p className="mt-1 text-[11px] font-medium tracking-[0.04em] text-zinc-400">
          {season} Global Calendar
        </p>
      </div>

      {/* Top-Right Search Capsule */}
      <div
        ref={searchContainerRef}
        className={`absolute right-4 top-4 z-30 w-[calc(100%-175px)] max-w-[260px] sm:right-6 sm:top-5 sm:w-[300px] sm:max-w-[300px] ${hudClass}`}
      >
        <div className="wt-search-capsule flex h-10 items-center gap-2 rounded-full px-3.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-zinc-400" aria-hidden="true" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search circuits"
            aria-label="Search circuits, Grand Prix, or countries"
            className="h-full min-w-0 flex-1 bg-transparent text-xs text-white placeholder:text-zinc-500 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              aria-label="Clear search"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {searchOpen && (
          <div
            role="listbox"
            aria-label="Circuit search results"
            className="wt-search-dropdown wt-scroll-thin mt-2 max-h-[280px] overflow-y-auto rounded-2xl p-1.5"
          >
            {searchResults.length > 0 ? (
              searchResults.map(({ race }, index) => {
                const isActiveIdx = index === searchActiveIndex;
                const flagUrl = getFlagUrl(race.country);
                return (
                  <button
                    key={race.round}
                    type="button"
                    role="option"
                    aria-selected={isActiveIdx}
                    onMouseEnter={() => setSearchActiveIndex(index)}
                    onClick={() => selectRace(race, true)}
                    className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition ${
                      isActiveIdx ? 'bg-red-500/20 text-white' : 'text-zinc-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="w-7 shrink-0 font-mono text-[11px] font-semibold tabular-nums text-amber-200/90">
                      R{String(race.round).padStart(2, '0')}
                    </span>
                    {flagUrl && (
                      <img src={flagUrl} alt="" width={16} height={12} loading="lazy" decoding="async" className="h-3 w-4 shrink-0 rounded-[1px] object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium leading-tight">{race.name}</p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {race.locality.split(',')[0].trim()}, {race.country}
                      </p>
                    </div>
                  </button>
                );
              })
            ) : (
              <p className="px-3 py-4 text-center text-xs text-zinc-400">No circuits match “{searchQuery}”.</p>
            )}
          </div>
        )}
      </div>

      {/* Desktop Floating Circuit Detail Card */}
      {cardOpen && selectedItem && (
        <div className="absolute right-6 top-[78px] z-20 hidden w-[328px] lg:block xl:w-[342px]">
          <RaceDetails
            item={selectedItem}
            season={season}
            legContext={selectedLegContext}
            onClose={closeCard}
            onExplore={onExplore}
            onViewTyres={onViewTyres}
            onStepRound={stepRound}
            hasPrev={hasPrev}
            hasNext={hasNext}
          />
        </div>
      )}

      {/* Hover Tooltip */}
      {hovered && !cardOpen && (
        <div
          aria-hidden="true"
          className="wt-tooltip pointer-events-none absolute z-30 hidden -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-xl px-3 py-2 text-white md:block"
          style={{
            left: Math.max(96, Math.min(Math.max(96, hovered.stageWidth - 96), hovered.x)),
            top: Math.max(72, hovered.y),
          }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className="font-mono text-[11px] text-amber-200 tabular-nums">
              R{String(hovered.race.round).padStart(2, '0')}
            </span>
            <span>{hovered.race.locality.split(',')[0].trim()}</span>
          </div>
          <p className="mt-0.5 text-[11px] text-zinc-400 tabular-nums">
            {statusLabels[hovered.race.status]}
            {hoveredLegKm != null ? ` · ${formatDistanceKm(hoveredLegKm)}` : ''}
          </p>
        </div>
      )}

      {/* Bottom-Left Editorial Distance Readout, Timeline & Regional Mix */}
      {races.length > 0 && (
        <div
          className={`absolute bottom-4 left-4 z-20 w-[calc(100%-210px)] min-w-[180px] max-w-[330px] sm:bottom-6 sm:left-7 ${
            cardOpen ? 'hidden lg:block' : 'block'
          } ${hudClass}`}
        >
          {/* Distance headline */}
          <div className="pointer-events-none mb-2 flex items-baseline gap-1.5">
            <span className="font-mono text-[32px] font-light leading-none tracking-[-0.04em] text-white tabular-nums sm:text-[42px]">
              {formatDistanceCompact(seasonTour.totalDistanceKm)}
            </span>
            <span className="text-[12px] font-medium text-zinc-400 sm:text-[13px]">km/season</span>
          </div>
          <p className="pointer-events-none mb-2.5 text-[11px] tracking-[0.02em] text-zinc-400 tabular-nums sm:text-[11px]">
            {season} circuit tour
            {seasonTour.legs.length > 0
              ? ` · longest leg ${formatDistanceKm(
                  seasonTour.legs.reduce((max, leg) => Math.max(max, leg.distanceKm), 0),
                )}`
              : ''}
          </p>

          {/* Hairline season timeline scrubber */}
          <div className="relative flex h-5 items-center">
            <div className="h-[1px] w-full bg-white/15" aria-hidden="true" />
            {(() => {
              const activeIdx = activeCalloutRace
                ? Math.max(0, races.findIndex((r) => r.round === activeCalloutRace.round))
                : 0;
              const fillPct = races.length > 1 ? (activeIdx / (races.length - 1)) * 100 : 100;
              return (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 h-[1.5px] bg-gradient-to-r from-[#ff4a32] to-[#ffd2a6]"
                  style={{ width: `${fillPct}%` }}
                />
              );
            })()}
            <div
              className="absolute inset-0 flex items-center justify-between"
              role="listbox"
              aria-label="Season round timeline"
            >
              {races.map((race) => {
                const isSelected = race.round === selectedRound;
                const isNext = race.status === 'next';
                const isCancelled = race.status === 'cancelled';
                return (
                  <button
                    key={race.round}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-label={`Round ${race.round}: ${race.name}`}
                    title={`R${String(race.round).padStart(2, '0')} · ${race.country}`}
                    onClick={() => selectRace(race, true)}
                    className="group relative flex h-5 w-3 items-center justify-center focus:outline-none focus-visible:ring-1 focus-visible:ring-red-400"
                  >
                    <span
                      className={`rounded-full transition-transform duration-150 ${
                        isSelected
                          ? 'h-2.5 w-2.5 bg-[#fff0d4]'
                          : isNext
                            ? 'h-2 w-2 bg-[#ff4a32]'
                            : isCancelled
                              ? 'h-1 w-1 bg-zinc-600'
                              : 'h-1.5 w-1.5 bg-white/35 group-hover:scale-125 group-hover:bg-amber-200'
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          </div>

          {activeCalloutRace && (
            <button
              type="button"
              onClick={() => selectRace(activeCalloutRace, true)}
              className="mt-1.5 flex w-full items-center gap-2 text-left text-[11px] text-zinc-300 transition hover:text-white focus:outline-none focus-visible:ring-1 focus-visible:ring-red-400"
            >
              <span className="h-[1.5px] w-3 shrink-0 bg-[#ff5a3c]" aria-hidden="true" />
              <span className="truncate font-medium">
                R{String(activeCalloutRace.round).padStart(2, '0')} · {activeCalloutRace.country}
              </span>
              {(() => {
                const leg = seasonTour.legs.find((l) => l.toRound === activeCalloutRace.round);
                return leg ? (
                  <span className="ml-auto shrink-0 font-mono text-[11px] text-zinc-400 tabular-nums">
                    {formatDistanceKm(leg.distanceKm)}
                  </span>
                ) : null;
              })()}
            </button>
          )}

          {/* Hairline regional route mix bars */}
          <div className="pointer-events-none mt-3.5 hidden border-t border-white/[0.08] pt-3 sm:block">
            <p className="mb-2 text-[11px] font-medium tracking-[0.06em] text-zinc-400 uppercase">
              Regional mix
            </p>
            <div className="grid grid-cols-2 gap-x-5 gap-y-2">
              {regionMix.map((row) => (
                <div key={row.key}>
                  <div className="mb-1 flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300">{row.label}</span>
                    <span className="font-mono text-zinc-400 tabular-nums">{row.pct}%</span>
                  </div>
                  <div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.10]">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${row.pct}%`, backgroundColor: row.color }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Minimal Bottom-Right Orbital Controls (zero count text clutter) */}
      <div
        className={`absolute bottom-4 right-4 z-20 flex items-center gap-1 rounded-full border border-white/[0.12] bg-black/75 p-1 sm:bottom-6 sm:right-7 ${
          cardOpen ? 'hidden lg:flex' : 'flex'
        } ${hudClass}`}
      >
        <button
          type="button"
          onClick={() => setShowRoute((v) => !v)}
          aria-pressed={showRoute}
          aria-label={showRoute ? 'Hide season route arcs' : 'Show season route arcs'}
          title="Toggle season route arcs"
          className={`flex h-8 w-8 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
            showRoute ? 'bg-red-500/25 text-amber-200' : 'text-zinc-400 hover:bg-white/10 hover:text-white'
          }`}
        >
          <Route className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setAutoRotate((v) => !v)}
          aria-pressed={autoRotate}
          aria-label={autoRotate ? 'Pause rotation' : 'Resume rotation'}
          title={autoRotate ? 'Pause rotation' : 'Resume rotation'}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
            autoRotate ? 'text-zinc-200 hover:bg-white/10' : 'bg-red-500/25 text-red-200'
          }`}
        >
          {autoRotate ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </button>
        <button
          type="button"
          onClick={() => changeZoom(0.18)}
          aria-label="Zoom in"
          title="Zoom in"
          className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => changeZoom(-0.18)}
          aria-label="Zoom out"
          title="Zoom out"
          className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={resetCamera}
          aria-label="Reset view"
          title="Reset globe view"
          className="flex h-8 w-8 items-center justify-center rounded-full text-zinc-200 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
        {!reducedMotion && (
          <button
            type="button"
            onClick={replayIntro}
            aria-label="Replay sunrise intro"
            title="Replay entrance animation"
            className="flex h-8 w-8 items-center justify-center rounded-full text-amber-200/90 transition hover:bg-red-500/20 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {resourceError && (
        <div
          role="status"
          className="absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full border border-amber-500/25 bg-black/85 px-3.5 py-1.5 text-[11px] text-amber-200"
        >
          {resourceError}
        </div>
      )}

      {cardOpen && selectedItem && (
        <div className="absolute inset-x-3 bottom-3 z-30 lg:hidden">
          <RaceDetails
            item={selectedItem}
            season={season}
            legContext={selectedLegContext}
            mobile
            onClose={closeCard}
            onExplore={onExplore}
            onViewTyres={onViewTyres}
            onStepRound={stepRound}
            hasPrev={hasPrev}
            hasNext={hasNext}
          />
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {cardOpen && selectedItem
          ? `Selected Round ${selectedItem.race.round}: ${selectedItem.race.name}`
          : `${season} World Tour overview.`}
      </p>
    </section>
  );
}
