"use client";

import React, { useEffect, useState, useRef, useMemo } from "react";
import mqtt from "mqtt";
// Importamos SweetAlert2
import Swal from 'sweetalert2'; 
import {
  Wifi, WifiOff, Thermometer, Droplets, Power, Lightbulb,
  RefreshCw, Moon, Sun, Activity, BarChart3, Cpu
} from "lucide-react";
import { format } from "date-fns";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend
} from 'recharts';

// ==========================================
// CONFIGURACIÓN Y CONSTANTES
// ==========================================

const MQTT_CONFIG = {
  url: "wss://l46d1e5e.ala.us-east-1.emqxsl.com:8084/mqtt",
  options: {
    username: "big-data-001",
    password: "1Q2W3E4R5T6Y",
    clientId: "web_dashboard_" + Math.random().toString(16).substr(2, 8),
    clean: true,
    reconnectPeriod: 1000,
  }
};

const TOPICS = {
  DATA: "/class/idgs12/evaluacion2/2022371107/data",
  CMD: "/class/idgs12/evaluacion2/2022371107/cmd",
  OTA: "/class/idgs12/evaluacion2/2022371107/update",
};

// ==========================================
// CONFIGURACIÓN DE SWEETALERT (TOAST)
// ==========================================
const Toast = Swal.mixin({
  toast: true,
  position: 'top-end',
  showConfirmButton: false,
  timer: 3000,
  timerProgressBar: true,
  didOpen: (toast) => {
    toast.addEventListener('mouseenter', Swal.stopTimer)
    toast.addEventListener('mouseleave', Swal.resumeTimer)
  }
});

// ==========================================
// TIPOS E INTERFACES
// ==========================================

interface SensorData {
  temp: number;
  hum: number;
  relay: boolean;
  led: boolean;
  timestamp: number;
  version: string;
  lastUpdate: number | null;
}

interface ChartPoint {
  time: string;
  temp: number;
  hum: number;
}

// ==========================================
// COMPONENTES UI REUTILIZABLES
// ==========================================

const StatCard = ({
  title,
  value,
  icon: Icon,
  statusColor,
  darkMode,
  children,
  footer
}: any) => (
  <div className={`relative overflow-hidden p-6 rounded-2xl transition-all duration-300 group hover:shadow-lg ${darkMode ? "bg-slate-900 border border-slate-800" : "bg-white border border-slate-200 shadow-sm"
    }`}>
    <div className="flex justify-between items-start z-10 relative">
      <div>
        <p className="text-sm font-medium text-slate-500 dark:text-slate-400">{title}</p>
        <p className={`text-4xl font-bold mt-2 tracking-tight ${statusColor.text}`}>
          {value}
        </p>
      </div>
      <div className={`p-3 rounded-xl transition-colors ${statusColor.bg} ${statusColor.text}`}>
        <Icon size={24} />
      </div>
    </div>
    <div className="mt-4">
      {footer}
    </div>
    {children}
  </div>
);

const ControlButton = ({ onClick, colorClass, label }: { onClick: () => void, colorClass: string, label: string }) => (
  <button
    onClick={onClick}
    className={`${colorClass} text-white font-bold py-3 px-4 rounded-xl transition-all shadow-lg active:scale-95 text-sm md:text-base`}
  >
    {label}
  </button>
);

const CustomTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-white dark:bg-slate-800 p-3 border border-slate-200 dark:border-slate-700 shadow-xl rounded-lg text-xs backdrop-blur-md">
        <p className="font-bold text-slate-700 dark:text-slate-200 mb-2 border-b border-slate-100 dark:border-slate-700 pb-1">{label}</p>
        {payload.map((entry: any, index: number) => (
          <div key={index} className="flex items-center gap-2 mb-1">
            <span className="w-2 h-2 rounded-full shadow-sm" style={{ backgroundColor: entry.color }}></span>
            <span className="text-slate-600 dark:text-slate-300 font-medium">
              {entry.name === 'temp' ? 'Temp: ' : 'Hum: '}
              <span className="font-bold text-slate-800 dark:text-white">{entry.value}</span>
              {entry.name === 'temp' ? '°C' : '%'}
            </span>
          </div>
        ))}
      </div>
    );
  }
  return null;
};

// ==========================================
// COMPONENTE PRINCIPAL
// ==========================================
export default function Dashboard() {
  // --- Estados ---
  const [client, setClient] = useState<mqtt.MqttClient | null>(null);
  const [status, setStatus] = useState<"Conectado" | "Desconectado" | "Conectando">("Desconectado");
  const [darkMode, setDarkMode] = useState(false);
  const [chartView, setChartView] = useState<"temp" | "hum" | "both">("both");

  const [data, setData] = useState<SensorData>({
    temp: 0, hum: 0, relay: false, led: false,
    timestamp: 0, version: "Desconocida", lastUpdate: null,
  });

  const [history, setHistory] = useState<ChartPoint[]>([]);
  const clientRef = useRef<mqtt.MqttClient | null>(null);

  // --- Efectos ---

  useEffect(() => {
    const root = document.documentElement;
    darkMode ? root.classList.add('dark') : root.classList.remove('dark');
  }, [darkMode]);

  useEffect(() => {
    if (clientRef.current) return;

    console.log("Conectando a MQTT...");
    const mqttClient = mqtt.connect(MQTT_CONFIG.url, MQTT_CONFIG.options);

    mqttClient.on("connect", () => {
      setStatus("Conectado");
      mqttClient.subscribe(TOPICS.DATA);
      Toast.fire({
        icon: 'success',
        title: 'Conectado al servidor MQTT'
      });
    });

    mqttClient.on("error", (err) => {
      console.error("Error MQTT:", err);
      setStatus("Desconectado");
    });

    mqttClient.on("offline", () => setStatus("Desconectado"));

    mqttClient.on("message", (topic, msg) => {
      if (topic === TOPICS.DATA) processMessage(msg.toString());
    });

    clientRef.current = mqttClient;
    setClient(mqttClient);

    return () => {
      clientRef.current?.end();
      clientRef.current = null;
    };
  }, []);

  // --- Lógica de Negocio ---
  const processMessage = (msg: string) => {
    try {
      const parts = msg.split("|");
      const now = Date.now();
      let { temp, hum, relay, led, version, timestamp } = data;

      parts.forEach((part) => {
        const val = part.substring(1);
        if (part.startsWith("tt")) timestamp = parseInt(part.substring(2));
        else if (part.startsWith("t")) temp = parseFloat(val);
        else if (part.startsWith("h")) hum = parseFloat(val);
        else if (part.startsWith("a")) relay = val === "1";
        else if (part.startsWith("b")) led = val === "1";
        else if (part.startsWith("v")) version = val;
      });

      setData({ temp, hum, relay, led, timestamp, version, lastUpdate: now });

      setHistory(prev => {
        const newPoint = { time: format(now, "HH:mm:ss"), temp, hum };
        const newHistory = [...prev, newPoint];
        return newHistory.length > 20 ? newHistory.slice(newHistory.length - 20) : newHistory;
      });
    } catch (e) {
      console.error("Error parseando payload:", e);
    }
  };

  const sendCmd = (cmd: string) => {
    if (client && status === "Conectado") {
      client.publish(TOPICS.CMD, cmd);
      // Feedback visual tipo Toast
      Toast.fire({
        icon: 'info',
        title: `Comando enviado: ${cmd}`
      });
    } else {
      Swal.fire({
        icon: 'error',
        title: 'Desconectado',
        text: 'No hay conexión con el servidor MQTT.',
        confirmButtonColor: '#e11d48' // Rose color
      });
    }
  };

  // --- LOGICA MODIFICADA CON SWEET ALERT ---
  const triggerOTA = () => {
    if (client && status === "Conectado") {
      Swal.fire({
        title: '¿Actualizar Firmware?',
        text: "Esta acción reiniciará el dispositivo ESP32 para cargar la nueva versión.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#4f46e5', // Indigo-600
        cancelButtonColor: '#e11d48', // Rose-600
        confirmButtonText: 'Sí, actualizar',
        cancelButtonText: 'Cancelar',
        background: darkMode ? '#1e293b' : '#fff', // Adapta el fondo al modo oscuro
        color: darkMode ? '#fff' : '#1e293b'
      }).then((result) => {
        if (result.isConfirmed) {
          client.publish(TOPICS.OTA, "firmware_update");
          Swal.fire({
            title: '¡Enviado!',
            text: 'La orden de actualización ha sido enviada.',
            icon: 'success',
            confirmButtonColor: '#4f46e5',
            background: darkMode ? '#1e293b' : '#fff',
            color: darkMode ? '#fff' : '#1e293b'
          });
        }
      });
    } else {
      Swal.fire({
        icon: 'error',
        title: 'Error de conexión',
        text: 'Debes estar conectado para realizar esta acción.',
        background: darkMode ? '#1e293b' : '#fff',
        color: darkMode ? '#fff' : '#1e293b'
      });
    }
  };

  // Lógica de colores y estilos
  const tempStatus = useMemo(() => {
    const t = data.temp;
    if (t < 25) return {
      text: "text-cyan-700 dark:text-cyan-400",
      bg: "bg-cyan-50 dark:bg-cyan-900/30",
      border: "border-cyan-200 dark:border-cyan-800",
      label: "FRÍO"
    };
    if (t > 30) return {
      text: "text-red-700 dark:text-red-400",
      bg: "bg-red-50 dark:bg-red-900/30",
      border: "border-red-200 dark:border-red-800",
      label: "CALIENTE"
    };
    return {
      text: "text-emerald-700 dark:text-emerald-400",
      bg: "bg-emerald-50 dark:bg-emerald-900/30",
      border: "border-emerald-200 dark:border-emerald-800",
      label: "NORMAL"
    };
  }, [data.temp]);

  const getDeviceStyles = (isActive: boolean, activeColor: "emerald" | "amber") => ({
    text: isActive
      ? `text-${activeColor}-600 dark:text-${activeColor}-400`
      : "text-slate-500 dark:text-slate-500",
    bg: isActive
      ? `bg-${activeColor}-100 dark:bg-${activeColor}-500/10`
      : "bg-slate-100 dark:bg-slate-800",
    bar: isActive ? `w-full bg-${activeColor}-500` : "w-0"
  });

  const relayStyles = getDeviceStyles(data.relay, "emerald");
  const ledStyles = getDeviceStyles(data.led, "amber");

  // --- Renderizado ---
  return (
    <div className={`min-h-screen transition-colors duration-500 ease-in-out ${darkMode ? "bg-slate-950 text-slate-100" : "bg-slate-50 text-slate-900"}`}>

      {/* HEADER */}
      <header className="px-4 md:px-6 py-4 shadow-sm bg-white/80 dark:bg-slate-900/80 backdrop-blur-md flex justify-between items-center sticky top-0 z-50 border-b border-slate-200 dark:border-slate-800 transition-colors duration-500">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-600 rounded-lg shadow-lg shadow-blue-500/20 shrink-0">
            <Activity className="w-5 h-5 md:w-6 md:h-6 text-white" />
          </div>
          <div className="flex flex-col justify-center">
            <h1 className="text-lg md:text-xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">IoT Dashboard</h1>
            <p className="hidden md:block text-xs text-slate-500 dark:text-slate-400 font-medium">Evaluación 3 | Uriel Sánchez</p>
          </div>
        </div>

        <div className="flex items-center gap-2 md:gap-4">
          <div className={`flex items-center gap-2 px-2 md:px-3 py-1.5 rounded-full text-xs font-bold border transition-all duration-300 ${status === "Conectado"
              ? "bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:border-emerald-500/20"
              : "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-500/10 dark:text-rose-400 dark:border-rose-500/20"
            }`}>
            {status === "Conectado" ? <Wifi size={14} /> : <WifiOff size={14} />}
            <span className="hidden sm:inline">{status.toUpperCase()}</span>
          </div>

          <button
            onClick={() => setDarkMode(!darkMode)}
            className="p-2 md:p-2.5 rounded-full bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-blue-500 border border-slate-200 dark:border-slate-700 shadow-sm shrink-0"
          >
            {darkMode ? <Sun size={18} className="text-amber-400 fill-amber-400" /> : <Moon size={18} className="text-slate-600 fill-slate-600" />}
          </button>
        </div>
      </header>

      <main className="container mx-auto p-4 md:p-8 space-y-8">

        {/* SECTION: KPI CARDS */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Activity className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            <h2 className="text-sm font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Monitoreo en Tiempo Real</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">

            {/* 1. Temperatura */}
            <StatCard
              title="Temperatura"
              value={`${data.temp.toFixed(1)}°C`}
              icon={Thermometer}
              darkMode={darkMode}
              statusColor={tempStatus}
              footer={
                <span className={`px-2.5 py-1 rounded-md text-xs font-bold border ${tempStatus.bg} ${tempStatus.text} ${tempStatus.border}`}>
                  {tempStatus.label}
                </span>
              }
            />

            {/* 2. Humedad */}
            <StatCard
              title="Humedad"
              value={`${data.hum.toFixed(1)}%`}
              icon={Droplets}
              darkMode={darkMode}
              statusColor={{ text: "text-blue-600 dark:text-blue-400", bg: "bg-blue-50 dark:bg-blue-500/10" }}
              footer={
                <span className="text-xs font-medium text-slate-500 dark:text-slate-500">Humedad Relativa</span>
              }
            />

            {/* 3. Relé */}
            <StatCard
              title="Estado Relé"
              value={data.relay ? "ACTIVO" : "INACTIVO"}
              icon={Power}
              darkMode={darkMode}
              statusColor={relayStyles}
              footer={
                <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                  <div className={`h-full transition-all duration-500 ${relayStyles.bar}`}></div>
                </div>
              }
            />

            {/* 4. LED */}
            <StatCard
              title="Luz Indicadora"
              value={data.led ? "ENCENDIDA" : "APAGADA"}
              icon={Lightbulb}
              darkMode={darkMode}
              statusColor={ledStyles}
              footer={
                <div className="w-full bg-slate-100 dark:bg-slate-800 h-1.5 rounded-full overflow-hidden">
                  <div className={`h-full transition-all duration-500 ${ledStyles.bar}`}></div>
                </div>
              }
            />
          </div>
        </section>

        {/* SECTION: CHART */}
        <section className={`p-6 rounded-2xl transition-all duration-300 ${darkMode ? "bg-slate-900 border border-slate-800" : "bg-white border border-slate-200 shadow-sm"}`}>
          <div className="flex flex-col sm:flex-row justify-between items-center mb-8 gap-4">
            <div className="w-full sm:w-auto">
              <h2 className="text-lg font-bold text-slate-800 dark:text-white flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-blue-500" /> Historial
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">Tendencias recientes</p>
            </div>

            <div className="flex w-full sm:w-auto bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              {["temp", "hum", "both"].map((view) => (
                <button
                  key={view}
                  onClick={() => setChartView(view as any)}
                  className={`flex-1 sm:flex-none px-4 py-1.5 text-xs font-bold rounded-lg transition-all capitalize ${chartView === view
                      ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm ring-1 ring-slate-200 dark:ring-0"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    }`}
                >
                  {view === "both" ? "Ambas" : view === "temp" ? "Temp" : "Hum"}
                </button>
              ))}
            </div>
          </div>

          <div className="h-[350px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={history} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="colorTemp" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="colorHum" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.3} />
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={darkMode ? "#1e293b" : "#e2e8f0"} />
                <XAxis dataKey="time" tick={{ fill: darkMode ? '#94a3b8' : '#475569', fontSize: 11, fontWeight: 500 }} axisLine={false} tickLine={false} dy={10} />
                <YAxis tick={{ fill: darkMode ? '#94a3b8' : '#475569', fontSize: 11, fontWeight: 500 }} axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Legend wrapperStyle={{ paddingTop: "20px" }} iconType="circle" />
                {(chartView === "temp" || chartView === "both") && (
                  <Area type="monotone" dataKey="temp" name="Temperatura" stroke="#ef4444" strokeWidth={3} fillOpacity={1} fill="url(#colorTemp)" activeDot={{ r: 6, strokeWidth: 0 }} />
                )}
                {(chartView === "hum" || chartView === "both") && (
                  <Area type="monotone" dataKey="hum" name="Humedad" stroke="#3b82f6" strokeWidth={3} fillOpacity={1} fill="url(#colorHum)" activeDot={{ r: 6, strokeWidth: 0 }} />
                )}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* SECTION: CONTROLS */}
        <section>
          <div className="flex items-center gap-2 mb-4">
            <Cpu className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            <h2 className="text-sm font-bold text-slate-600 dark:text-slate-400 uppercase tracking-wider">Centro de Control</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

            {/* Control Relé */}
            <div className={`p-6 rounded-2xl transition-all duration-300 ${darkMode ? "bg-slate-900 border border-slate-800" : "bg-white border border-slate-200 shadow-sm"}`}>
              <h3 className="font-bold text-lg mb-6 flex items-center gap-2 text-slate-800 dark:text-white">
                <Power className="w-5 h-5 text-slate-500" /> Control de Relé
              </h3>
              <div className="grid grid-cols-3 gap-3">
                <ControlButton onClick={() => sendCmd("relay_on")} label="ON" colorClass="bg-emerald-600 hover:bg-emerald-500 shadow-emerald-500/20" />
                <ControlButton onClick={() => sendCmd("relay_off")} label="OFF" colorClass="bg-rose-600 hover:bg-rose-500 shadow-rose-500/20" />
                <ControlButton onClick={() => sendCmd("auto")} label="AUTO" colorClass="bg-blue-600 hover:bg-blue-500 shadow-blue-500/20" />
              </div>
              <p className="text-xs text-slate-400 mt-4 text-center">Modo Manual desactiva la lógica automática.</p>
            </div>

            {/* Control LED */}
            <div className={`p-6 rounded-2xl transition-all duration-300 ${darkMode ? "bg-slate-900 border border-slate-800" : "bg-white border border-slate-200 shadow-sm"}`}>
              <h3 className="font-bold text-lg mb-6 flex items-center gap-2 text-slate-800 dark:text-white">
                <Lightbulb className="w-5 h-5 text-slate-500" /> Control de LED
              </h3>
              <div className="grid grid-cols-2 gap-4">
                <ControlButton onClick={() => sendCmd("led_on")} label="ENCENDER" colorClass="bg-amber-500 hover:bg-amber-400 shadow-amber-500/20" />
                <ControlButton onClick={() => sendCmd("led_off")} label="APAGAR" colorClass="bg-slate-700 hover:bg-slate-600 shadow-slate-500/20" />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: FOOTER */}
        <section className={`p-6 rounded-2xl border transition-all duration-300 ${darkMode ? "bg-slate-900/50 border-slate-800 border-dashed" : "bg-white border-slate-200 shadow-sm"}`}>
          <div className="flex flex-col md:flex-row justify-between items-center gap-6">
            <div className="text-sm space-y-2 text-center md:text-left">
              <p className="text-slate-500 dark:text-slate-400">Firmware Actual: <span className="font-mono bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-0">{data.version}</span></p>
              <p className="text-slate-500 dark:text-slate-400">
                Última Actualización: <span className="text-slate-700 dark:text-slate-300 font-medium">{data.lastUpdate ? format(data.lastUpdate, "HH:mm:ss dd/MM/yyyy") : "Esperando datos..."}</span>
              </p>
            </div>

            <button
              onClick={triggerOTA}
              className="w-full md:w-auto flex justify-center items-center gap-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-xl shadow-lg shadow-indigo-500/20 transition-all active:scale-95"
            >
              <RefreshCw size={18} />
              <span className="font-bold text-sm">Actualizar Firmware OTA</span>
            </button>
          </div>
        </section>

      </main>
    </div>
  );
}