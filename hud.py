"""
Live Tkinter Telemetry HUD for obd_controller.py.

Displays a real-time rotating steering wheel, brake/gas pedal fill bars,
polling rate (Hz), and Xbox 360 button indicators.
"""

from __future__ import annotations

import math
import threading
import tkinter as tk
from dataclasses import dataclass, field
from typing import Callable, Optional, Set


@dataclass
class TelemetryState:
    """Thread-safe snapshot of vehicle + virtual controller state."""
    angle_deg: float = 0.0
    steer_x: int = 0
    brake_bar: float = 0.0
    brake_trig: int = 0
    accel_pct: float = 0.0
    accel_trig: int = 0
    pressed_buttons: Set[str] = field(default_factory=set)
    hz: float = 0.0
    status: str = "Connecting..."
    error: Optional[str] = None


class TelemetryHUD:
    """Dark-themed Tkinter window visualizing steering, pedals, and buttons."""

    BG = "#111418"
    PANEL = "#1A1F26"
    BORDER = "#2A313C"
    TEXT = "#E6EDF3"
    MUTED = "#8B949E"
    ACCENT = "#3FB950"      # Gas green
    BRAKE = "#F85149"       # Brake red
    WHEEL_RIM = "#30363D"
    WHEEL_STRIPE = "#FF7B72"
    BTN_ON = "#58A6FF"
    BTN_OFF = "#21262D"

    BUTTON_LAYOUT = [
        ("A", "A"), ("B", "B"), ("X", "X"), ("Y", "Y"),
        ("LB", "LB"), ("RB", "RB"), ("START", "START"), ("BACK", "BACK"),
        ("DPAD_UP", "▲"), ("DPAD_DOWN", "▼"), ("DPAD_LEFT", "◀"), ("DPAD_RIGHT", "▶"),
    ]

    def __init__(
        self,
        get_state: Callable[[], TelemetryState],
        on_close: Callable[[], None],
        on_tap_a: Optional[Callable[[], None]] = None,
        title: str = "MQB OBD2 → Xbox 360 Telemetry",
    ) -> None:
        self._get_state = get_state
        self._on_close = on_close
        self._on_tap_a = on_tap_a

        self.root = tk.Tk()
        self.root.title(title)
        self.root.configure(bg=self.BG)
        self.root.geometry("680x440")
        self.root.resizable(False, False)
        self.root.protocol("WM_DELETE_WINDOW", self._handle_close)

        self._build_ui()

    def _build_ui(self) -> None:
        # Top status bar
        top = tk.Frame(self.root, bg=self.PANEL, highlightbackground=self.BORDER, highlightthickness=1)
        top.pack(fill=tk.X, padx=12, pady=(12, 8))

        self.lbl_status = tk.Label(
            top, text="Connecting...", fg=self.TEXT, bg=self.PANEL,
            font=("Segoe UI", 10, "bold"), padx=10, pady=6
        )
        self.lbl_status.pack(side=tk.LEFT)

        self.lbl_hz = tk.Label(
            top, text="0.0 Hz", fg=self.BTN_ON, bg=self.PANEL,
            font=("Consolas", 11, "bold"), padx=10, pady=6
        )
        self.lbl_hz.pack(side=tk.RIGHT)

        if self._on_tap_a is not None:
            self.btn_tap_a = tk.Button(
                top, text="Tap A (3s)", fg="#0D1117", bg=self.BTN_ON,
                activebackground="#79C0FF", font=("Segoe UI", 9, "bold"),
                relief=tk.FLAT, padx=10, pady=2, cursor="hand2",
                command=self._start_tap_a_countdown,
            )
            self.btn_tap_a.pack(side=tk.RIGHT, padx=(0, 8), pady=4)

        # Middle area: Steering Wheel (left) + Pedals (right)
        mid = tk.Frame(self.root, bg=self.BG)
        mid.pack(fill=tk.BOTH, expand=True, padx=12, pady=4)

        # Steering panel
        steer_frame = tk.Frame(mid, bg=self.PANEL, highlightbackground=self.BORDER, highlightthickness=1)
        steer_frame.pack(side=tk.LEFT, fill=tk.BOTH, expand=True, padx=(0, 6))

        tk.Label(
            steer_frame, text="STEERING WHEEL (LEFT STICK X)", fg=self.MUTED,
            bg=self.PANEL, font=("Segoe UI", 9, "bold")
        ).pack(pady=(8, 0))

        self.wheel_canvas = tk.Canvas(
            steer_frame, width=280, height=210, bg=self.PANEL, highlightthickness=0
        )
        self.wheel_canvas.pack()

        self.lbl_steer = tk.Label(
            steer_frame, text="0.0°  |  XInput: 0", fg=self.TEXT,
            bg=self.PANEL, font=("Consolas", 10)
        )
        self.lbl_steer.pack(pady=(0, 8))

        # Pedals panel
        pedal_frame = tk.Frame(mid, bg=self.PANEL, highlightbackground=self.BORDER, highlightthickness=1)
        pedal_frame.pack(side=tk.RIGHT, fill=tk.BOTH, expand=True, padx=(6, 0))

        tk.Label(
            pedal_frame, text="PEDALS (LT / RT)", fg=self.MUTED,
            bg=self.PANEL, font=("Segoe UI", 9, "bold")
        ).pack(pady=(8, 0))

        self.pedal_canvas = tk.Canvas(
            pedal_frame, width=280, height=210, bg=self.PANEL, highlightthickness=0
        )
        self.pedal_canvas.pack()

        self.lbl_pedals = tk.Label(
            pedal_frame, text="Brake: 0.0 bar (0)   Gas: 0.0% (0)", fg=self.TEXT,
            bg=self.PANEL, font=("Consolas", 9)
        )
        self.lbl_pedals.pack(pady=(0, 8))

        # Bottom buttons panel
        btn_frame = tk.Frame(self.root, bg=self.PANEL, highlightbackground=self.BORDER, highlightthickness=1)
        btn_frame.pack(fill=tk.X, padx=12, pady=(8, 12))

        tk.Label(
            btn_frame, text="XBOX 360 BUTTONS", fg=self.MUTED,
            bg=self.PANEL, font=("Segoe UI", 8, "bold")
        ).pack(anchor=tk.W, padx=10, pady=(6, 2))

        grid = tk.Frame(btn_frame, bg=self.PANEL)
        grid.pack(fill=tk.X, padx=10, pady=(2, 8))

        self._btn_widgets: dict[str, tk.Label] = {}
        for idx, (key, label) in enumerate(self.BUTTON_LAYOUT):
            w = tk.Label(
                grid, text=label, width=6, pady=4,
                bg=self.BTN_OFF, fg=self.MUTED,
                font=("Segoe UI", 9, "bold"),
                relief=tk.FLAT,
            )
            w.grid(row=idx // 6, column=idx % 6, padx=4, pady=3, sticky="ew")
            self._btn_widgets[key] = w
        for col in range(6):
            grid.columnconfigure(col, weight=1)

    def _draw_steering_wheel(self, angle_deg: float, steer_x: int) -> None:
        c = self.wheel_canvas
        c.delete("all")
        cx, cy, r = 140, 96, 72

        # Outer rim
        c.create_oval(cx - r, cy - r, cx + r, cy + r, outline=self.WHEEL_RIM, width=14)
        c.create_oval(cx - r, cy - r, cx + r, cy + r, outline="#484F58", width=2)

        # Rotate spokes & top center marker (clockwise positive = right turn)
        rad = math.radians(angle_deg)
        # Top marker (at -90 deg when angle=0)
        m_ang = rad - math.pi / 2
        mx1 = cx + (r - 8) * math.cos(m_ang)
        my1 = cy + (r - 8) * math.sin(m_ang)
        mx2 = cx + (r + 8) * math.cos(m_ang)
        my2 = cy + (r + 8) * math.sin(m_ang)
        c.create_line(mx1, my1, mx2, my2, fill=self.WHEEL_STRIPE, width=6)

        # Three spokes (left, right, bottom)
        for base_deg in (0, 180, 90):
            s_rad = rad + math.radians(base_deg)
            sx = cx + (r - 6) * math.cos(s_rad)
            sy = cy + (r - 6) * math.sin(s_rad)
            c.create_line(cx, cy, sx, sy, fill="#30363D", width=10)

        # Center hub
        c.create_oval(cx - 20, cy - 20, cx + 20, cy + 20, fill="#21262D", outline="#484F58", width=2)
        c.create_text(cx, cy, text="VW/Š", fill=self.MUTED, font=("Segoe UI", 8, "bold"))

        # XInput bar at bottom (-32768 .. +32767)
        bar_x0, bar_x1, bar_y = 30, 250, 190
        mid_x = (bar_x0 + bar_x1) / 2
        c.create_rectangle(bar_x0, bar_y - 5, bar_x1, bar_y + 5, fill="#21262D", outline=self.BORDER)
        norm = max(-1.0, min(1.0, steer_x / 32767.0))
        fill_x = mid_x + norm * ((bar_x1 - bar_x0) / 2)
        c.create_rectangle(
            min(mid_x, fill_x), bar_y - 5, max(mid_x, fill_x), bar_y + 5,
            fill=self.BTN_ON, outline=""
        )
        c.create_line(mid_x, bar_y - 8, mid_x, bar_y + 8, fill=self.MUTED, width=1)

    def _draw_pedals(self, brake_trig: int, accel_trig: int) -> None:
        c = self.pedal_canvas
        c.delete("all")
        top_y, bot_y = 24, 184
        height = bot_y - top_y

        pedals = [
            ("BRAKE (LT)", 65, 115, brake_trig / 255.0, self.BRAKE),
            ("GAS (RT)", 165, 215, accel_trig / 255.0, self.ACCENT),
        ]
        for label, x0, x1, frac, color in pedals:
            frac = max(0.0, min(1.0, frac))
            c.create_rectangle(x0, top_y, x1, bot_y, fill="#21262D", outline=self.BORDER, width=2)
            fill_top = bot_y - frac * height
            if frac > 0.005:
                c.create_rectangle(x0 + 2, fill_top, x1 - 2, bot_y - 2, fill=color, outline="")
            c.create_text((x0 + x1) / 2, bot_y + 14, text=label, fill=self.MUTED, font=("Segoe UI", 8, "bold"))
            c.create_text((x0 + x1) / 2, top_y - 10, text=f"{int(round(frac * 100))}%", fill=self.TEXT, font=("Consolas", 9, "bold"))

    def _refresh(self) -> None:
        st = self._get_state()
        status_text = f"ERROR: {st.error}" if st.error else st.status
        self.lbl_status.config(
            text=status_text,
            fg=self.BRAKE if st.error else self.TEXT,
        )
        self.lbl_hz.config(text=f"{st.hz:5.1f} Hz")
        self.lbl_steer.config(text=f"{st.angle_deg:+6.1f}°  |  XInput: {st.steer_x:6d}")
        self.lbl_pedals.config(
            text=f"Brake: {st.brake_bar:4.1f} bar ({st.brake_trig:3d})   Gas: {st.accel_pct:4.1f}% ({st.accel_trig:3d})"
        )

        self._draw_steering_wheel(st.angle_deg, st.steer_x)
        self._draw_pedals(st.brake_trig, st.accel_trig)

        for key, widget in self._btn_widgets.items():
            if key in st.pressed_buttons:
                widget.config(bg=self.BTN_ON, fg="#0D1117")
            else:
                widget.config(bg=self.BTN_OFF, fg=self.MUTED)

        self.root.after(25, self._refresh)

    def _start_tap_a_countdown(self, remaining: int = 3) -> None:
        if remaining > 0:
            self.btn_tap_a.config(text=f"Tap A in {remaining}s...", state=tk.DISABLED, bg="#D29922")
            self.root.after(1000, lambda: self._start_tap_a_countdown(remaining - 1))
        else:
            if self._on_tap_a is not None:
                self._on_tap_a()
            self.btn_tap_a.config(text="Tapped A!", bg=self.ACCENT)
            self.root.after(800, lambda: self.btn_tap_a.config(
                text="Tap A (3s)", state=tk.NORMAL, bg=self.BTN_ON
            ))

    def _handle_close(self) -> None:
        self._on_close()
        self.root.destroy()

    def run(self) -> None:
        self.root.after(25, self._refresh)
        self.root.mainloop()
