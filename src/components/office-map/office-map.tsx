"use client";

import { useEffect, useRef } from "react";
import type { AgentState } from "@/lib/office/events";
import type { OfficeLayout } from "@/lib/office/layout";
import type { OfficeScene, SceneAgent, SceneMeeting, Theme } from "./scene";

type Props = {
  layout: OfficeLayout;
  agents: SceneAgent[];
  meetings: SceneMeeting[];
  states: Record<string, AgentState>;
  selected: string | null;
  onSelect: (agentId: string) => void;
  /** Último traspaso a animar (cambia de `key` en cada evento). */
  handoff: { key: number; from: string; to: string } | null;
  /** Última tarea completada a celebrar (cambia de `key` en cada evento). */
  celebrate: { key: number; agentIds: string[] } | null;
  label: string;
  labels: { yourTurn: string; planning: string; closing: string };
  /** Vista de una sala: más detalle y más zoom. */
  detailed?: boolean;
  maxScale?: number;
  /** Clic en el suelo de una sala (para "entrar" en ella). */
  onRoomSelect?: (roomId: string) => void;
};

function readTheme(el: HTMLElement): Theme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    surface: v("--surface", "#ffffff"),
    foreground: v("--foreground", "#1c1b19"),
    muted: v("--muted", "#6b6862"),
    border: v("--border", "#e3e0d9"),
    accent: v("--accent", "#2f5bd3"),
    danger: v("--danger", "#b42318"),
  };
}

/**
 * Lienzo PixiJS de la oficina. PixiJS se carga solo en el navegador. La escena se reconstruye si cambia la
 * distribución o los agentes; los estados, la selección y los traspasos se aplican sin reconstruir.
 */
export function OfficeMap({
  layout,
  agents,
  meetings,
  states,
  selected,
  onSelect,
  handoff,
  celebrate,
  label,
  labels,
  detailed = false,
  maxScale,
  onRoomSelect,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OfficeScene | null>(null);
  const onSelectRef = useRef(onSelect);
  const statesRef = useRef(states);
  const selectedRef = useRef(selected);
  const labelsRef = useRef(labels);
  const meetingsRef = useRef(meetings);
  const layoutRef = useRef(layout);
  const agentsRef = useRef(agents);
  const onRoomSelectRef = useRef(onRoomSelect);
  // La escena solo se reconstruye si cambia de verdad lo que se dibuja (no por un refresco con datos iguales).
  const sceneKey = JSON.stringify({ d: layout.desks, r: layout.rooms, a: agents.map((x) => [x.id, x.name, x.appearance, x.focus, x.screen]) });
  useEffect(() => {
    layoutRef.current = layout;
    agentsRef.current = agents;
    onRoomSelectRef.current = onRoomSelect;
    labelsRef.current = labels;
    meetingsRef.current = meetings;
    onSelectRef.current = onSelect;
    statesRef.current = states;
    selectedRef.current = selected;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let cleanup = () => {};

    void (async () => {
      const { Application } = await import("pixi.js");
      const { OfficeScene } = await import("./scene");
      if (disposed) return;
      const app = new Application();
      const init = app.init({
        resizeTo: host,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
      });
      cleanup = () => {
        observer?.disconnect();
        sceneRef.current?.destroy();
        sceneRef.current = null;
        void init.then(() => app.destroy({ removeView: true, releaseGlobalResources: true }, { children: true }));
      };
      await init;
      if (disposed) return;
      app.canvas.setAttribute("aria-hidden", "true");
      host.appendChild(app.canvas);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const scene = new OfficeScene(
        app,
        layoutRef.current,
        agentsRef.current,
        readTheme(host),
        (id) => onSelectRef.current(id),
        reduced,
        labelsRef.current,
        { detailed, maxScale, onRoomSelect: onRoomSelectRef.current ? (id) => onRoomSelectRef.current?.(id) : undefined },
      );
      scene.setStates(statesRef.current);
      scene.setMeetings(meetingsRef.current);
      scene.select(selectedRef.current);
      sceneRef.current = scene;
      app.renderer.on("resize", (w, h) => scene.fit(w, h));
      observer = new ResizeObserver(() => app.queueResize());
      observer.observe(host);
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [sceneKey, detailed, maxScale]);

  useEffect(() => {
    sceneRef.current?.setStates(states);
  }, [states]);

  useEffect(() => {
    sceneRef.current?.select(selected);
  }, [selected]);

  useEffect(() => {
    sceneRef.current?.setMeetings(meetings);
  }, [meetings]);

  useEffect(() => {
    if (handoff) sceneRef.current?.handoff(handoff.from, handoff.to);
  }, [handoff]);

  useEffect(() => {
    if (celebrate) sceneRef.current?.celebrate(celebrate.agentIds);
  }, [celebrate]);

  return <div ref={hostRef} role="img" aria-label={label} className="h-full w-full" />;
}
