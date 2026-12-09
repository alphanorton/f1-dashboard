import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Route,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { GrandPrixRace } from '@/models/grandPrix';
import { getFlagUrl } from '@/lib/flags';
import { isReducedMotionActive, subscribeReducedMotion } from '@/lib/motionPrefs';
import './world-tour.css';
import {
  STAR_FIELD,
  chooseLabelOffset,
  drawAtmosphereHalo,
  drawGrid,
  drawSeasonRoute,
  drawTelemetryRing,
  fetchCachedGlobeJson,
  isCompactGlobeHardware,
  makeWorldTexture,
  radians,
  radiansPerTurn,
  renderSphereToCanvas,
  statusColors,
  statusLabels,
  worldPoint,
  type CameraState,
  type CircuitSummary,
  type CircuitsData,
  type GeographyData,
  type GlobeFilter,
  type LocatedRace,
  type LocationData,
  type MarkerPosition,
} from './worldTour/geoMath';
import { RaceDetails } from './worldTour/RaceDetailsPanel';

export { NextRaceGlobe } from './worldTour/NextRaceGlobe';

export function WorldTourGlobe({ races, season }: { races: GrandPrixRace[]; season: number }) {
  const navigate = useNavigate();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<CameraState>({
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    vx: 0,
    vy: 0,
    zoom: 1,
    targetZoom: 1,
    focusPending: false,
    pauseUntil: 0,
    dragging: false,
  });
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

  const [geography, setGeography] = useState<GeographyData | null>(null);
  const [locations, setLocations] = useState<LocationData | null>(null);
  const [circuitSummaries, setCircuitSummaries] = useState<CircuitSummary[]>([]);
  const [resourceError, setResourceError] = useState<string | null>(null);
  const [selectedRound, setSelectedRound] = useState<number | null>(() =>
    races.find((race) => race.status === 'next')?.round ?? races[0]?.round ?? null,
  );
  const [statusFilter, setStatusFilter] = useState<GlobeFilter>('all');
  const [showRoute, setShowRoute] = useState(true);
  const [autoRotate, setAutoRotate] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);
  const [hovered, setHovered] = useState<{ race: GrandPrixRace; x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([
      fetchCachedGlobeJson<GeographyData>('/data/world-countries.geojson'),
      fetchCachedGlobeJson<LocationData>(`/data/world-tour-locations-${season}.json`),
      fetchCachedGlobeJson<CircuitsData>('/data/circuits.json'),
    ]).then(([worldResult, locationResult, circuitResult]) => {
      if (cancelled) return;
      const messages: string[] = [];
      if (worldResult.status === 'fulfilled') setGeography(worldResult.value);
      else messages.push('World outlines are unavailable; showing race markers on a plain globe.');

      if (locationResult.status === 'fulfilled') setLocations(locationResult.value);
      else messages.push('Verified circuit locations could not be loaded.');

      if (circuitResult.status === 'fulfilled') setCircuitSummaries(circuitResult.value.circuits ?? []);
      else messages.push('Some local circuit details are unavailable.');

      setResourceError(messages.join(' '));
    });

    return () => {
      cancelled = true;
    };
  }, [season]);

  useEffect(() => {
    setReducedMotion(isReducedMotionActive());
    return subscribeReducedMotion(setReducedMotion);
  }, []);

  const locationLookup = useMemo(() => new Map((locations?.locations ?? []).map((item) => [item.calendarCircuit, item])), [locations]);
  const circuitLookup = useMemo(() => new Map(circuitSummaries.map((circuit) => [circuit.id, circuit])), [circuitSummaries]);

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

  const filteredRaces = useMemo(() => {
    if (statusFilter === 'all') return locatedRaces;
    if (statusFilter === 'sprint') return locatedRaces.filter((item) => item.race.isSprint);
    return locatedRaces.filter((item) => item.race.status === statusFilter);
  }, [locatedRaces, statusFilter]);

  const selectedItem = useMemo(
    () => locatedRaces.find((item) => item.race.round === selectedRound) ?? null,
    [locatedRaces, selectedRound],
  );

  const selectedFilteredIndex = useMemo(
    () => filteredRaces.findIndex((item) => item.race.round === selectedRound),
    [filteredRaces, selectedRound],
  );

  const locatedCount = locatedRaces.filter((item) => item.location).length;
  const filterCounts = useMemo(
    () => ({
      all: races.length,
      completed: races.filter((r) => r.status === 'completed').length,
      next: races.filter((r) => r.status === 'next').length,
      upcoming: races.filter((r) => r.status === 'upcoming').length,
      sprint: races.filter((r) => r.isSprint).length,
    }),
    [races],
  );

  const scheduleResume = useCallback(() => {
    if (resumeTimerRef.current !== null) window.clearTimeout(resumeTimerRef.current);
    if (reducedMotion || !autoRotate) return;
    resumeTimerRef.current = window.setTimeout(() => invalidateRef.current(), 5200);
  }, [reducedMotion, autoRotate]);

  const selectRace = useCallback(
    (race: GrandPrixRace, openMobilePanel = true) => {
      const coordinate = locationLookup.get(race.circuit);
      setSelectedRound(race.round);
      if (openMobilePanel) setMobilePanelOpen(true);
      setHovered(null);
      const camera = cameraRef.current;
      camera.vx = 0;
      camera.vy = 0;
      camera.pauseUntil = performance.now() + 5000;
      if (coordinate) {
        camera.targetYaw = -coordinate.longitude * radians;
        camera.targetPitch = Math.max(-1.15, Math.min(1.15, coordinate.latitude * radians));
        camera.focusPending = !reducedMotion;
        if (reducedMotion) {
          camera.yaw = camera.targetYaw;
          camera.pitch = camera.targetPitch;
        }
      }
      invalidateRef.current();
      scheduleResume();
    },
    [locationLookup, reducedMotion, scheduleResume],
  );

  const stepRound = useCallback(
    (delta: -1 | 1) => {
      const pool = filteredRaces.length > 0 ? filteredRaces : locatedRaces;
      if (pool.length === 0) return;
      const currentIndex = pool.findIndex((item) => item.race.round === selectedRound);
      const nextIndex = currentIndex === -1 ? 0 : Math.max(0, Math.min(pool.length - 1, currentIndex + delta));
      selectRace(pool[nextIndex].race, false);
    },
    [filteredRaces, locatedRaces, selectedRound, selectRace],
  );

  useEffect(() => {
    if (!stripRef.current || selectedRound === null) return;
    const target = stripRef.current.querySelector<HTMLElement>(`[data-round="${selectedRound}"]`);
    target?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest', inline: 'center' });
  }, [selectedRound, reducedMotion]);

  useEffect(() => {
    if (!locations || selectedRound === null) return;
    const race = races.find((item) => item.round === selectedRound);
    const location = race ? locationLookup.get(race.circuit) : undefined;
    if (!location) return;
    const camera = cameraRef.current;
    camera.targetYaw = -location.longitude * radians;
    camera.targetPitch = Math.max(-1.15, Math.min(1.15, location.latitude * radians));
    camera.focusPending = !reducedMotion;
    if (reducedMotion) {
      camera.yaw = camera.targetYaw;
      camera.pitch = camera.targetPitch;
    }
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let frame = 0;
    let lastTime = 0;
    let disposed = false;
    let projectedCanvas: HTMLCanvasElement | null = null;
    let projectedContext: CanvasRenderingContext2D | null = null;
    let projectedImage: ImageData | null = null;
    const compact = isCompactGlobeHardware();
    const frameInterval = compact ? 38 : 28;
    const texture = geography ? makeWorldTexture(geography, compact) : null;
    const context = canvas.getContext('2d');
    if (!context) {
      setResourceError('Canvas drawing is unavailable in this browser.');
      return;
    }

    const draw = (now: number) => {
      if (disposed || document.hidden) {
        frame = 0;
        return;
      }
      if (lastTime && now - lastTime < frameInterval) {
        frame = window.requestAnimationFrame(draw);
        return;
      }
      const camera = cameraRef.current;
      const width = canvas.clientWidth || 360;
      const height = canvas.clientHeight || 420;
      const dpr = Math.min(window.devicePixelRatio || 1, compact ? 1.85 : 2);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, width, height);

      context.save();
      for (const star of STAR_FIELD) {
        const twinkle = reducedMotion ? 0.48 : 0.28 + 0.42 * (0.5 + 0.5 * Math.sin(now * 0.0014 + star.phase));
        context.fillStyle = `rgba(210, 232, 255, ${twinkle.toFixed(2)})`;
        context.beginPath();
        context.arc(star.nx * width, star.ny * height, star.size, 0, radiansPerTurn);
        context.fill();
      }
      context.restore();

      const cx = width / 2;
      const cy = height / 2;
      const baseRadius = Math.max(118, Math.min(width * 0.39, height * 0.43));
      const radius = baseRadius * camera.zoom;

      if (camera.focusPending) {
        let yawDelta = camera.targetYaw - camera.yaw;
        yawDelta = Math.atan2(Math.sin(yawDelta), Math.cos(yawDelta));
        camera.yaw += yawDelta * 0.1;
        camera.pitch += (camera.targetPitch - camera.pitch) * 0.1;
        if (Math.abs(yawDelta) < 0.002 && Math.abs(camera.targetPitch - camera.pitch) < 0.002) {
          camera.yaw = camera.targetYaw;
          camera.pitch = camera.targetPitch;
          camera.focusPending = false;
        }
      } else if (!camera.dragging && (Math.abs(camera.vx) > 0.0002 || Math.abs(camera.vy) > 0.0002)) {
        camera.yaw += camera.vx;
        camera.pitch = Math.max(-1.2, Math.min(1.2, camera.pitch + camera.vy));
        camera.targetYaw = camera.yaw;
        camera.targetPitch = camera.pitch;
        camera.vx *= 0.92;
        camera.vy *= 0.9;
        if (Math.abs(camera.vx) <= 0.0002) camera.vx = 0;
        if (Math.abs(camera.vy) <= 0.0002) camera.vy = 0;
      }

      camera.zoom += (camera.targetZoom - camera.zoom) * 0.18;
      if (Math.abs(camera.targetZoom - camera.zoom) < 0.001) camera.zoom = camera.targetZoom;

      const shouldAutoSpin =
        !reducedMotion && autoRotate && !camera.focusPending && !camera.dragging && Math.abs(camera.vx) < 0.0004 && now >= camera.pauseUntil;
      if (shouldAutoSpin && lastTime) {
        camera.yaw += Math.min(0.08, (now - lastTime) / 1000) * 0.075;
      }
      lastTime = now;

      drawAtmosphereHalo(context, cx, cy, radius);

      if (texture) {
        const maxDim = compact ? 560 : 720;
        const dimension = Math.min(maxDim, Math.max(240, Math.ceil(radius * 2 * dpr)));
        if (!projectedCanvas) {
          projectedCanvas = document.createElement('canvas');
          projectedContext = projectedCanvas.getContext('2d');
        }
        if (projectedCanvas && projectedContext) {
          if (projectedCanvas.width !== dimension || projectedCanvas.height !== dimension) {
            projectedCanvas.width = dimension;
            projectedCanvas.height = dimension;
            projectedImage = projectedContext.createImageData(dimension, dimension);
          }
          if (projectedImage) {
            renderSphereToCanvas(projectedImage, texture, camera.yaw, camera.pitch, dimension);
            projectedContext.putImageData(projectedImage, 0, 0);
            context.save();
            context.beginPath();
            context.arc(cx, cy, radius, 0, radiansPerTurn);
            context.clip();
            context.drawImage(projectedCanvas, cx - radius, cy - radius, radius * 2, radius * 2);
            drawGrid(context, camera, cx, cy, radius);
            if (showRoute) {
              drawSeasonRoute(context, filteredRaces, selectedRound, camera, cx, cy, radius, now, reducedMotion);
            }
            context.restore();
          }
        }
      } else {
        const gradient = context.createRadialGradient(cx - radius * 0.32, cy - radius * 0.35, radius * 0.08, cx, cy, radius);
        gradient.addColorStop(0, '#1c2230');
        gradient.addColorStop(0.68, '#0c0f17');
        gradient.addColorStop(1, '#07090d');
        context.fillStyle = gradient;
        context.beginPath();
        context.arc(cx, cy, radius, 0, radiansPerTurn);
        context.fill();
        drawGrid(context, camera, cx, cy, radius);
        if (showRoute) {
          drawSeasonRoute(context, filteredRaces, selectedRound, camera, cx, cy, radius, now, reducedMotion);
        }
      }

      drawTelemetryRing(context, cx, cy, radius, camera.yaw);

      const markerPositions: MarkerPosition[] = [];
      filteredRaces.forEach(({ race, location }) => {
        if (!location) return;
        const point = worldPoint(location.latitude, location.longitude, camera, cx, cy, radius);
        if (point.depth <= 0.025) return;
        markerPositions.push({
          race,
          x: point.x,
          y: point.y,
          depth: point.depth,
          radius: race.round === selectedRound ? 8.5 : 6,
        });
      });

      markerPositions.sort((a, b) => {
        if (a.race.round === selectedRound) return 1;
        if (b.race.round === selectedRound) return -1;
        return a.depth - b.depth;
      });
      markerPositionsRef.current = markerPositions;

      const labels: Array<{ left: number; top: number; right: number; bottom: number }> = [];
      const pulsePhase = (now % 1800) / 1800;

      markerPositions.forEach((marker) => {
        const active = marker.race.round === selectedRound;
        const isNext = marker.race.status === 'next';
        const isHovered = hovered?.race.round === marker.race.round;
        const color = statusColors[marker.race.status];

        context.save();
        context.globalAlpha = Math.min(1, 0.56 + marker.depth * 0.44);

        if (!reducedMotion && (active || isNext)) {
          const ringR = 7 + pulsePhase * (active ? 16 : 12);
          context.beginPath();
          context.arc(marker.x, marker.y, ringR, 0, radiansPerTurn);
          context.strokeStyle = active
            ? `rgba(255, 75, 85, ${(1 - pulsePhase) * 0.72})`
            : `rgba(255, 110, 110, ${(1 - pulsePhase) * 0.45})`;
          context.lineWidth = 1.4;
          context.stroke();
        }

        context.beginPath();
        context.arc(marker.x, marker.y, active ? 11.5 : isHovered ? 9.5 : 7.5, 0, radiansPerTurn);
        context.fillStyle = active ? 'rgba(255, 67, 78, 0.25)' : 'rgba(4, 10, 17, 0.78)';
        context.fill();

        context.beginPath();
        context.arc(marker.x, marker.y, active ? 5.2 : 3.9, 0, radiansPerTurn);
        context.fillStyle = color;
        context.fill();

        context.lineWidth = active ? 1.8 : 1.25;
        context.strokeStyle = marker.race.isSprint ? '#fbbf24' : '#e2edf7';
        context.beginPath();
        context.arc(marker.x, marker.y, active ? 8 : 6.2, 0, radiansPerTurn);
        context.stroke();

        const forceLabel = active || isHovered || isNext;
        if (forceLabel || marker.depth > 0.22) {
          const text = active
            ? `R${String(marker.race.round).padStart(2, '0')} · ${marker.race.country}`
            : `R${String(marker.race.round).padStart(2, '0')}`;
          context.font = active
            ? '700 10px ui-monospace, SFMono-Regular, Menlo, monospace'
            : '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
          const labelWidth = context.measureText(text).width + 12;
          const labelHeight = active ? 20 : 17;
          const offset = chooseLabelOffset(marker.x, marker.y, labelWidth, labelHeight, labels, forceLabel);
          if (offset) {
            const labelX = marker.x + offset[0];
            const labelY = marker.y + offset[1];
            context.beginPath();
            context.moveTo(marker.x, marker.y);
            context.lineTo(labelX, labelY);
            context.strokeStyle = active ? 'rgba(255, 89, 97, 0.9)' : 'rgba(196, 210, 223, 0.5)';
            context.lineWidth = 0.85;
            context.stroke();

            context.beginPath();
            context.roundRect(labelX - labelWidth / 2, labelY - labelHeight / 2, labelWidth, labelHeight, 5);
            context.fillStyle = active ? 'rgba(94, 17, 25, 0.95)' : 'rgba(7, 14, 22, 0.88)';
            context.fill();
            context.strokeStyle = active ? 'rgba(255, 95, 104, 0.9)' : `${color}88`;
            context.lineWidth = 0.9;
            context.stroke();

            context.fillStyle = '#f8fafc';
            context.textAlign = 'center';
            context.textBaseline = 'middle';
            context.fillText(text, labelX, labelY + 0.5);
          }
        }
        context.restore();
      });

      const edge = context.createRadialGradient(cx, cy, radius * 0.72, cx, cy, radius * 1.02);
      edge.addColorStop(0, 'rgba(5, 12, 21, 0)');
      edge.addColorStop(0.88, 'rgba(6, 12, 20, 0.04)');
      edge.addColorStop(1, 'rgba(2, 6, 12, 0.5)');
      context.fillStyle = edge;
      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.fill();

      context.beginPath();
      context.arc(cx, cy, radius, 0, radiansPerTurn);
      context.strokeStyle = 'rgba(226, 232, 240, 0.24)';
      context.lineWidth = 1.2;
      context.stroke();

      const hasInertia = Math.abs(camera.vx) > 0.0002 || Math.abs(camera.vy) > 0.0002;
      const hasAmbientAnimation =
        !reducedMotion &&
        (autoRotate || showRoute || markerPositions.some((m) => m.race.round === selectedRound || m.race.status === 'next'));
      const moving =
        camera.focusPending || hasInertia || Math.abs(camera.targetZoom - camera.zoom) > 0.001 || hasAmbientAnimation;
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
  }, [geography, filteredRaces, reducedMotion, selectedRound, showRoute, autoRotate, hovered]);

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
      camera.targetZoom = Math.max(0.78, Math.min(1.75, camera.targetZoom + (event.deltaY < 0 ? 0.1 : -0.1)));
      camera.pauseUntil = performance.now() + 5000;
      invalidateRef.current();
      scheduleResume();
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [scheduleResume]);

  const resetCamera = useCallback(() => {
    const camera = cameraRef.current;
    const selectedLoc = selectedItem?.location;
    camera.vx = 0;
    camera.vy = 0;
    camera.targetYaw = selectedLoc ? -selectedLoc.longitude * radians : 0;
    camera.targetPitch = selectedLoc ? Math.max(-1.15, Math.min(1.15, selectedLoc.latitude * radians)) : 0;
    camera.targetZoom = 1;
    camera.focusPending = !reducedMotion;
    if (reducedMotion) {
      camera.yaw = camera.targetYaw;
      camera.pitch = camera.targetPitch;
      camera.zoom = 1;
    }
    camera.pauseUntil = performance.now() + 5000;
    invalidateRef.current();
    scheduleResume();
  }, [reducedMotion, scheduleResume, selectedItem]);

  const changeZoom = useCallback(
    (amount: number) => {
      const camera = cameraRef.current;
      camera.targetZoom = Math.max(0.78, Math.min(1.75, camera.targetZoom + amount));
      camera.pauseUntil = performance.now() + 5000;
      invalidateRef.current();
      scheduleResume();
    },
    [scheduleResume],
  );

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
    camera.pauseUntil = performance.now() + 5000;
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
      const scale = Math.max(150, Math.min(rect.width, rect.height) * 0.42) * camera.zoom;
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
      camera.pitch = Math.max(-1.2, Math.min(1.2, drag.pitch + dy / scale));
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
      .filter(({ point, distance }) => distance <= Math.max(16, point.radius + 8))
      .sort((a, b) => a.distance - b.distance)[0]?.point;
    canvas.style.cursor = marker ? 'pointer' : 'grab';
    setHovered(marker ? { race: marker.race, x, y } : null);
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
        .filter(({ point, distance }) => distance <= Math.max(18, point.radius + 9))
        .sort((a, b) => a.distance - b.distance)[0]?.point;
      if (marker) selectRace(marker.race);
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
    if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      stepRound(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      stepRound(1);
    }
  };

  const onExplore = (id: string) => navigate(`/track-map?circuit=${encodeURIComponent(id)}`);
  const onViewTyres = (round: number) => navigate(`/tyres?round=${round}`);
  const hoveredCity = hovered?.race.locality.split(',')[0].trim();
  const hoverLabel = hovered ? `R${String(hovered.race.round).padStart(2, '0')} · ${hoveredCity}, ${hovered.race.country}` : null;
  const selectedVenueLabel = selectedItem
    ? `${selectedItem.race.locality.split(',')[0].trim()}, ${selectedItem.race.country}`
    : null;

  const filterPool = filteredRaces.length > 0 ? filteredRaces : locatedRaces;
  const hasPrev = selectedFilteredIndex > 0;
  const hasNext = selectedFilteredIndex !== -1 && selectedFilteredIndex < filterPool.length - 1;

  return (
    <section
      aria-label={`${season} F1 World Tour`}
      onKeyDown={handleKeyDown}
      className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b0d14]/95 shadow-[0_22px_80px_rgba(0,0,0,0.42)]"
    >
      <div className="flex flex-col gap-4 border-b border-white/[0.07] px-4 py-4 sm:px-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.22em] text-red-400">
              {season} Championship Map
            </p>
            <h2 className="mt-1 text-xl font-black tracking-tight text-white sm:text-2xl">F1 World Tour</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-3 sm:min-w-[250px] sm:flex-initial">
              <Flag className="h-4 w-4 shrink-0 text-red-400" />
              <span className="sr-only">Select a Grand Prix</span>
              <select
                value={selectedRound ?? ''}
                onChange={(event) => {
                  const round = Number(event.target.value);
                  const race = races.find((item) => item.round === round);
                  if (race) selectRace(race);
                }}
                className="h-full min-w-0 flex-1 appearance-none bg-transparent text-xs font-semibold text-white outline-none [&>option]:bg-gray-900"
              >
                {races.map((race) => (
                  <option key={race.round} value={race.round}>
                    R{String(race.round).padStart(2, '0')} · {race.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              aria-pressed={showRoute}
              onClick={() => setShowRoute((current) => !current)}
              className={`flex h-11 items-center justify-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                showRoute
                  ? 'border-red-400/40 bg-red-500/15 text-red-100'
                  : 'border-white/10 bg-white/[0.035] text-gray-300 hover:bg-white/[0.07]'
              }`}
            >
              <Route className="h-4 w-4" />
              Season route
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div role="tablist" aria-label="Filter globe markers" className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All stops', count: filterCounts.all },
                { id: 'completed', label: 'Completed', count: filterCounts.completed },
                { id: 'next', label: 'Next', count: filterCounts.next },
                { id: 'upcoming', label: 'Upcoming', count: filterCounts.upcoming },
                { id: 'sprint', label: 'Sprint', count: filterCounts.sprint },
              ] as Array<{ id: GlobeFilter; label: string; count: number }>
            ).map((chip) => {
              const active = statusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(chip.id)}
                  className={`min-h-9 rounded-lg border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                    active
                      ? 'border-red-500/60 bg-red-500/15 text-white'
                      : 'border-white/10 bg-white/[0.025] text-gray-400 hover:bg-white/[0.06] hover:text-gray-200'
                  }`}
                >
                  {chip.label} <span className="ml-1 font-mono text-[11px] tabular-nums opacity-75">{chip.count}</span>
                </button>
              );
            })}
          </div>
          <p className="font-mono text-[11px] text-gray-400 tabular-nums">
            {locatedCount}/{races.length} mapped · Showing {filteredRaces.filter((r) => r.location).length}
          </p>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 p-3 sm:p-4 xl:grid-cols-[minmax(0,1fr)_330px] xl:gap-5 xl:p-5">
        <div className="min-w-0 space-y-3">
          <div className="world-tour-globe relative h-[430px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[radial-gradient(ellipse_at_50%_40%,rgba(225,6,0,0.11),rgba(7,9,13,0.98)_72%)] sm:h-[500px] xl:h-[560px]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-30"
              style={{
                backgroundImage:
                  'linear-gradient(rgba(255,255,255,.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.04) 1px, transparent 1px)',
                backgroundSize: '32px 32px',
              }}
            />
            <canvas
              ref={canvasRef}
              aria-label={`Interactive ${season} race globe. Drag to rotate, scroll or use controls to zoom, and click any visible round marker.`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
              onPointerLeave={() => setHovered(null)}
              className="absolute inset-0 h-full w-full cursor-grab touch-none"
            />

            <div className="absolute right-3 top-3 z-10 flex flex-col gap-1.5 sm:right-4 sm:top-4">
              <button
                type="button"
                onClick={() => changeZoom(0.14)}
                aria-label="Zoom in"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/80 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <Plus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => changeZoom(-0.14)}
                aria-label="Zoom out"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/80 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <Minus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAutoRotate((current) => !current)}
                aria-pressed={autoRotate}
                aria-label={autoRotate ? 'Pause auto-rotation' : 'Resume auto-rotation'}
                title={autoRotate ? 'Pause auto-rotation' : 'Resume auto-rotation'}
                className={`flex h-10 w-10 items-center justify-center rounded-xl border shadow-lg backdrop-blur focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                  autoRotate
                    ? 'border-white/10 bg-gray-950/80 text-gray-200 hover:bg-gray-800'
                    : 'border-red-400/40 bg-red-950/80 text-red-200 hover:bg-red-900/80'
                }`}
              >
                {autoRotate ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={resetCamera}
                aria-label="Reset globe view"
                title="Focus selected race & reset zoom"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-gray-950/80 text-gray-200 shadow-lg backdrop-blur hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            </div>

            {selectedVenueLabel && (
              <div className="pointer-events-none absolute left-3 top-3 z-10 flex max-w-[calc(100%-72px)] items-center gap-2.5 rounded-xl border border-white/10 bg-gray-950/80 px-3 py-2 shadow-lg backdrop-blur sm:left-4 sm:top-4">
                <div className="min-w-0">
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-red-400 tabular-nums">
                    R{String(selectedItem?.race.round).padStart(2, '0')} · Selected stop
                  </p>
                  <p className="truncate text-xs font-bold text-white sm:text-sm">{selectedVenueLabel}</p>
                </div>
              </div>
            )}

            <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-white/[0.08] bg-gray-950/75 px-2.5 py-2 text-[10px] font-medium text-gray-300 backdrop-blur sm:bottom-4 sm:left-4 sm:gap-x-4">
              {(['completed', 'next', 'upcoming', 'cancelled'] as const).map((status) => (
                <span key={status} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColors[status] }} />
                  {statusLabels[status]}
                </span>
              ))}
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="h-2 w-2 rounded-full border border-amber-300" />
                Sprint
              </span>
            </div>

            {hoverLabel && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute z-20 max-w-[240px] -translate-x-1/2 -translate-y-[calc(100%+12px)] truncate rounded-lg border border-white/15 bg-gray-950/95 px-3 py-1.5 text-xs font-semibold text-white shadow-xl"
                style={{ left: hovered?.x, top: hovered?.y }}
              >
                {hoverLabel}
              </div>
            )}

            {resourceError && (
              <div
                role="status"
                className="absolute bottom-16 left-3 right-3 z-10 rounded-lg border border-amber-500/20 bg-gray-950/90 px-3 py-2 text-xs text-amber-200 sm:left-4 sm:right-4"
              >
                {resourceError}
              </div>
            )}

            {mobilePanelOpen && selectedItem && (
              <div className="absolute inset-x-2 bottom-2 z-20 max-h-[68%] overflow-y-auto rounded-2xl shadow-2xl xl:hidden">
                <RaceDetails
                  item={selectedItem}
                  season={season}
                  mobile
                  onClose={() => setMobilePanelOpen(false)}
                  onExplore={onExplore}
                  onViewTyres={onViewTyres}
                  onStepRound={stepRound}
                  hasPrev={hasPrev}
                  hasNext={hasNext}
                />
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-2">
            <button
              type="button"
              onClick={() => stepRound(-1)}
              disabled={!hasPrev}
              aria-label="Previous round"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gray-950/60 text-gray-200 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>

            <div
              ref={stripRef}
              className="world-tour-strip flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
              role="listbox"
              aria-label="Chronological Grand Prix stops"
            >
              {filterPool.map(({ race }) => {
                const active = race.round === selectedRound;
                const flagUrl = getFlagUrl(race.country);
                return (
                  <button
                    key={race.round}
                    type="button"
                    data-round={race.round}
                    role="option"
                    aria-selected={active}
                    onClick={() => selectRace(race, false)}
                    className={`flex h-10 shrink-0 items-center gap-2 rounded-lg border px-2.5 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${
                      active
                        ? 'border-red-500/70 bg-red-500/15 text-white shadow-sm'
                        : 'border-white/[0.07] bg-gray-950/40 text-gray-300 hover:border-white/20 hover:bg-white/[0.05]'
                    }`}
                  >
                    {flagUrl ? (
                      <img src={flagUrl} alt="" className="h-3.5 w-5 rounded-[2px] object-cover" />
                    ) : (
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: statusColors[race.status] }} />
                    )}
                    <span className="font-mono text-[11px] font-bold tabular-nums">
                      R{String(race.round).padStart(2, '0')}
                    </span>
                    <span className="max-w-[92px] truncate text-xs font-medium">{race.country}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => stepRound(1)}
              disabled={!hasNext}
              aria-label="Next round"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gray-950/60 text-gray-200 transition hover:bg-white/10 disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <aside className="hidden min-w-0 xl:block">
          <RaceDetails
            item={selectedItem}
            season={season}
            onExplore={onExplore}
            onViewTyres={onViewTyres}
            onStepRound={stepRound}
            hasPrev={hasPrev}
            hasNext={hasNext}
          />
        </aside>

        <div className="xl:hidden">
          {!mobilePanelOpen && selectedItem && (
            <button
              type="button"
              onClick={() => setMobilePanelOpen(true)}
              className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.035] px-3.5 text-left text-xs font-semibold text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
            >
              <span className="min-w-0 truncate">
                R{String(selectedItem.race.round).padStart(2, '0')} · {selectedItem.race.name}
              </span>
              <span className="shrink-0 text-red-400">Open details</span>
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
