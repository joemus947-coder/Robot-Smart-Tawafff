
/* =========================================
   ROBOT SMART TAWAF
   MAIN JAVASCRIPT
   ESP32 + L298N + 5 IR SENSORS
   ESP32-CAM AI THINKER + DFPLAYER MINI
========================================= */

const $ = id => document.getElementById(id);

const state = {
    socket: null,
    connected: false,
    robotRunning: false,
    mode: "auto",
    speed: 150,
    currentCheckpoint: 1,
    currentTrack: 0,
    audioPlaying: false,
    cameraConnected: false,
    activeDirection: null,
    logs: [],
    assignments: {
        1: 1,
        2: 2,
        3: 3,
        4: 4,
        5: 1
    }
};

const tracks = [
    { id: 1, name: "Audio Checkpoint 01", file: "audio/audio1.mp3" },
    { id: 2, name: "Audio Checkpoint 02", file: "audio/audio2.mp3" },
    { id: 3, name: "Audio Checkpoint 03", file: "audio/audio3.mp3" },
    { id: 4, name: "Audio Checkpoint 04", file: "audio/audio4.mp3" }
];

const player = new Audio();
player.preload = "metadata";
player.volume = 20 / 30;


/* =========================================
   TOAST NOTIFICATION
========================================= */

function toast(message) {
    const element = $("toast");

    if (!element) return;

    element.textContent = message;
    element.classList.add("show");

    clearTimeout(toast.timer);

    toast.timer = setTimeout(() => {
        element.classList.remove("show");
    }, 2800);
}


/* =========================================
   HTML SECURITY
========================================= */

function escapeHTML(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}


/* =========================================
   ACTIVITY LOGS
========================================= */

function addLog(message, icon = "bi-activity") {
    const entry = {
        message,
        icon,
        time: new Date().toLocaleTimeString()
    };

    state.logs.unshift(entry);
    state.logs = state.logs.slice(0, 100);

    renderLogs();
}

function renderLogs() {
    const html = state.logs.length
        ? state.logs.map(log => `
            <div class="activity-item">
                <div class="activity-icon">
                    <i class="bi ${escapeHTML(log.icon)}"></i>
                </div>

                <div>
                    <strong>${escapeHTML(log.message)}</strong>
                    <small>${escapeHTML(log.time)}</small>
                </div>
            </div>
        `).join("")
        : "<p class='empty-message'>No activities recorded yet.</p>";

    if ($("dashboardLogs")) {
        $("dashboardLogs").innerHTML = html;
    }

    if ($("fullLogs")) {
        $("fullLogs").innerHTML = html;
    }
}


/* =========================================
   NAVIGATION
   CAMERA IS NOW INSIDE ROBOT CONTROLLER
========================================= */

const pageNames = {
    dashboard: "Dashboard",
    control: "Robot Controller",
    audio: "Audio Manager",
    checkpoint: "Checkpoint System",
    logs: "Activity Logs"
};

function openPage(page) {
    if (!$(page)) return;

    document.querySelectorAll(".page").forEach(section => {
        section.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach(link => {
        link.classList.toggle(
            "active",
            link.dataset.page === page
        );
    });

    $(page).classList.add("active");

    $("pageTitle").textContent =
        pageNames[page] || "Dashboard";

    $("sidebar").classList.remove("open");
}

document.querySelectorAll(".nav-link").forEach(link => {
    link.addEventListener("click", () => {
        openPage(link.dataset.page);
    });
});

document.querySelectorAll("[data-goto]").forEach(button => {
    button.addEventListener("click", () => {
        openPage(button.dataset.goto);
    });
});

$("menuToggle").addEventListener("click", () => {
    $("sidebar").classList.toggle("open");
});


/* =========================================
   DARK / LIGHT MODE
========================================= */

function applyTheme(theme) {
    const dark = theme === "dark";

    document.body.classList.toggle("dark", dark);

    $("themeToggle").innerHTML = dark
        ? '<i class="bi bi-sun"></i>'
        : '<i class="bi bi-moon-stars"></i>';
}

$("themeToggle").addEventListener("click", () => {
    const dark = !document.body.classList.contains("dark");

    const theme = dark ? "dark" : "light";

    applyTheme(theme);

    localStorage.setItem("robotTheme", theme);
});

const savedTheme = localStorage.getItem("robotTheme");

if (savedTheme) {
    applyTheme(savedTheme);
}


/* =========================================
   DATE
========================================= */

function updateDate() {
    $("currentDate").textContent = new Date().toLocaleDateString(
        "en-MY",
        {
            day: "numeric",
            month: "short",
            year: "numeric"
        }
    );
}

updateDate();


/* =========================================
   ESP32 WEBSOCKET CONNECTION
========================================= */

function updateConnectionUI(connected, shouldLog = true) {
    state.connected = connected;

    $("sidebarDot").classList.toggle("offline", !connected);

    $("sidebarConnection").textContent =
        connected ? "Connected" : "Disconnected";

    $("connectionStatus").textContent =
        connected ? "ONLINE" : "OFFLINE";

    $("connectBtn").innerHTML = connected
        ? '<i class="bi bi-wifi"></i> Disconnect Robot'
        : '<i class="bi bi-wifi"></i> Connect Robot';

    $("connectBtn").disabled = false;

    if (shouldLog) {
        addLog(
            connected
                ? "ESP32 connected successfully"
                : "ESP32 disconnected",
            connected ? "bi-wifi" : "bi-wifi-off"
        );
    }

    if (!connected) {
        state.robotRunning = false;
        state.activeDirection = null;
        updateRobotUI();
    }
}

function connectRobot() {
    if (state.connected && state.socket) {
        state.socket.close();
        return;
    }

    const address = prompt(
        "Enter ESP32 WebSocket address:",
        "ws://192.168.4.1/ws"
    );

    if (!address) return;

    let socket;

    try {
        socket = new WebSocket(address);
    } catch (error) {
        toast("Invalid WebSocket address.");
        return;
    }

    state.socket = socket;

    $("connectBtn").disabled = true;
    $("sidebarConnection").textContent = "Connecting...";

    socket.onopen = () => {
        if (state.socket !== socket) return;

        updateConnectionUI(true);

        toast("Robot connected!");

        sendCommand("GET_STATUS");

        sendCommand("GET_SENSORS");
    };

    socket.onmessage = event => {
        if (state.socket !== socket) return;

        try {
            const data = JSON.parse(event.data);
            handleESP32Data(data);
        } catch (error) {
            console.error("Invalid ESP32 message:", error);
        }
    };

    socket.onerror = () => {
        if (state.socket === socket) {
            toast("Connection error. Check ESP32 address.");
        }
    };

    socket.onclose = () => {
        if (state.socket !== socket) return;

        state.socket = null;

        updateConnectionUI(false);

        toast("Robot disconnected.");
    };
}

$("connectBtn").addEventListener("click", connectRobot);


/* =========================================
   SEND COMMAND TO ESP32
========================================= */

function sendCommand(command, extra = {}) {
    if (
        !state.connected ||
        !state.socket ||
        state.socket.readyState !== WebSocket.OPEN
    ) {
        toast("Robot is not connected.");
        return false;
    }

    const message = {
        type: "command",
        command,
        ...extra
    };

    state.socket.send(JSON.stringify(message));

    return true;
}


/* =========================================
   RECEIVE ESP32 DATA

   Expected messages:

   {"type":"status","running":true,"mode":"auto"}

   {"type":"checkpoint","id":2}

   {"type":"sensors","values":[1,0,0,1,1]}

   {"type":"audio","playing":true,"track":1}
========================================= */

function handleESP32Data(data) {

    if (!data || !data.type) return;

    /* ROBOT STATUS */

    if (data.type === "status") {

        if (typeof data.running === "boolean") {
            state.robotRunning = data.running;
        }

        if (data.mode === "auto" || data.mode === "manual") {
            state.mode = data.mode;
            updateModeUI();
        }

        updateRobotUI();
    }


    /* CHECKPOINT */

    if (data.type === "checkpoint") {
        updateCheckpoint(Number(data.id));
    }


    /* IR SENSORS */

    if (data.type === "sensors") {
        updateSensors(data.values);
    }


    /* AUDIO STATUS */

    if (data.type === "audio") {

        state.audioPlaying = Boolean(data.playing);

        if (data.track) {
            const index = tracks.findIndex(
                track => track.id === Number(data.track)
            );

            if (index !== -1) {
                state.currentTrack = index;

                $("nowPlaying").textContent =
                    tracks[index].name;

                $("audioTrackInfo").textContent =
                    `Track ${tracks[index].id}`;

                renderTracks();
            }
        }

        $("audioStatus").textContent =
            state.audioPlaying ? "PLAYING" : "IDLE";

        $("audioStatusText").textContent =
            state.audioPlaying
                ? `Track ${data.track || state.currentTrack + 1}`
                : "No audio playing";

        updatePlayIcon();
    }


    /* ESP32 MESSAGE */

    if (data.type === "message") {
        toast(data.message || "Robot message received");
    }
}


/* =========================================
   ROBOT STATUS UI
========================================= */

function updateRobotUI() {
    const running = state.robotRunning;

    $("robotStatus").textContent =
        running ? "RUNNING" : "STOPPED";

    $("robotModeText").textContent =
        running
            ? `${state.mode.toUpperCase()} mode`
            : "Standby mode";

    $("modeBadge").textContent =
        running
            ? state.mode.toUpperCase()
            : "STANDBY";

    $("robotDescription").textContent =
        running
            ? "Robot is currently operating."
            : "Robot is currently waiting for instructions.";
}


/* =========================================
   START ROBOT
========================================= */

function startRobot() {

    if (!state.connected) {
        toast("Connect the ESP32 before starting the robot.");
        return;
    }

    const command = state.mode === "auto"
        ? "START_AUTO"
        : "START_MANUAL";

    if (sendCommand(command)) {

        state.robotRunning = true;

        updateRobotUI();

        addLog(
            `${state.mode.toUpperCase()} mode started`,
            "bi-play-circle"
        );

        toast("Robot started.");
    }
}


/* =========================================
   STOP ROBOT
========================================= */

function stopRobot() {

    if (!state.connected) {
        toast("Robot is not connected.");
        return;
    }

    sendCommand("STOP");

    state.robotRunning = false;
    state.activeDirection = null;

    updateRobotUI();

    addLog("Robot STOP command issued", "bi-stop-circle");

    toast("Stop command sent.");
}


/* =========================================
   ROBOT BUTTONS
========================================= */

$("startAuto").addEventListener("click", () => {
    if (state.robotRunning) {
        toast("Stop the robot before changing mode.");
        return;
    }

    state.mode = "auto";

    updateModeUI();

    if (state.connected) {
        sendCommand("SET_MODE", { mode: "auto" });
    }

    startRobot();
});

$("stopRobot").addEventListener("click", stopRobot);

$("controlStart").addEventListener("click", startRobot);

$("controlStop").addEventListener("click", stopRobot);


/* =========================================
   EMERGENCY STOP
========================================= */

function emergencyStop() {

    if (state.connected) {
        sendCommand("EMERGENCY_STOP");
    }

    state.robotRunning = false;
    state.activeDirection = null;

    updateRobotUI();

    addLog(
        "EMERGENCY STOP activated",
        "bi-exclamation-triangle"
    );

    toast(
        state.connected
            ? "Emergency stop command sent."
            : "Robot offline. Emergency stop could not be sent."
    );
}

$("emergencyStop").addEventListener("click", emergencyStop);


/* =========================================
   AUTO / MANUAL MODE
========================================= */

document.querySelectorAll(".mode-option").forEach(button => {

    button.addEventListener("click", () => {

        if (state.robotRunning) {
            toast("Stop the robot before changing mode.");
            return;
        }

        const mode = button.dataset.mode;

        state.mode = mode;

        updateModeUI();

        if (state.connected) {
            sendCommand("SET_MODE", { mode });
        }

        addLog(
            `Operating mode changed to ${mode}`,
            "bi-gear"
        );
    });

});

function updateModeUI() {

    document.querySelectorAll(".mode-option").forEach(button => {

        button.classList.toggle(
            "selected",
            button.dataset.mode === state.mode
        );

    });

    $("controlMode").textContent =
        state.mode.toUpperCase();
}


/* =========================================
   MANUAL JOYSTICK
========================================= */

function movementStart(direction) {

    if (state.mode !== "manual") {
        toast("Select Manual Mode first.");
        return;
    }

    if (!state.robotRunning) {
        toast("Start the robot before using joystick.");
        return;
    }

    if (!state.connected) {
        toast("Robot is not connected.");
        return;
    }

    if (state.activeDirection) return;

    state.activeDirection = direction;

    const sent = sendCommand("MOVE", {
        direction,
        speed: state.speed
    });

    if (sent) {
        addLog(
            `Manual movement: ${direction}`,
            "bi-controller"
        );
    }
}

function movementStop() {

    if (!state.activeDirection) return;

    state.activeDirection = null;

    if (state.connected) {
        sendCommand("MOVE_STOP");
    }
}

document.querySelectorAll(".direction[data-direction]").forEach(button => {

    button.addEventListener("pointerdown", event => {

        event.preventDefault();

        movementStart(button.dataset.direction);

    });

    button.addEventListener("pointerup", movementStop);

    button.addEventListener("pointerleave", movementStop);

    button.addEventListener("pointercancel", movementStop);

});

window.addEventListener("blur", movementStop);


/* =========================================
   MOTOR SPEED
========================================= */

$("speedRange").addEventListener("input", event => {

    state.speed = Number(event.target.value);

    $("speedValue").textContent = state.speed;

    if (
        state.robotRunning &&
        state.mode === "manual" &&
        state.activeDirection &&
        state.connected
    ) {
        sendCommand("MOVE", {
            direction: state.activeDirection,
            speed: state.speed
        });
    }

});


/* =========================================
   CAMERA MONITORING
   CAMERA IS INSIDE ROBOT CONTROLLER
========================================= */

function loadCamera() {

    const url = $("cameraURL").value.trim();

    if (!url) {
        toast("Enter your ESP32-CAM stream URL.");
        return;
    }

    let parsedURL;

    try {
        parsedURL = new URL(url);

        if (!["http:", "https:"].includes(parsedURL.protocol)) {
            throw new Error("Invalid protocol");
        }

    } catch (error) {
        toast("Invalid camera URL.");
        return;
    }

    $("liveCamera").hidden = true;

    $("cameraPlaceholder").style.display = "flex";

    $("cameraStatus").textContent = "CONNECTING...";

    state.cameraConnected = false;

    $("liveCamera").src = parsedURL.href;

    addLog("Camera connection requested", "bi-camera-video");

    toast("Connecting to ESP32-CAM...");
}

$("loadCamera").addEventListener("click", loadCamera);


/* CAMERA LOADED */

$("liveCamera").addEventListener("load", () => {

    if (!$("liveCamera").src) return;

    $("liveCamera").hidden = false;

    $("cameraPlaceholder").style.display = "none";

    state.cameraConnected = true;

    $("cameraStatus").textContent = "CONNECTED";

    toast("Camera stream loaded.");

});


/* CAMERA ERROR */

$("liveCamera").addEventListener("error", () => {

    state.cameraConnected = false;

    $("liveCamera").hidden = true;

    $("cameraPlaceholder").style.display = "flex";

    $("cameraStatus").textContent = "STREAM ERROR";

    toast("Unable to load camera. Check the stream URL.");

});


/* DISCONNECT CAMERA */

function stopCamera() {

    $("liveCamera").src = "";

    $("liveCamera").hidden = true;

    $("cameraPlaceholder").style.display = "flex";

    state.cameraConnected = false;

    $("cameraStatus").textContent = "NOT CONNECTED";

    addLog("Camera disconnected", "bi-camera-video-off");

    toast("Camera disconnected.");
}

$("stopCamera").addEventListener("click", stopCamera);


/* =========================================
   AUDIO LIBRARY
========================================= */

function renderTracks() {

    $("trackList").innerHTML = tracks.map((track, index) => `

        <div class="track-item ${index === state.currentTrack ? "active" : ""}">

            <i class="bi bi-file-music"></i>

            <div>
                <strong>${escapeHTML(track.name)}</strong>
                <small>DFPlayer Track ${track.id}</small>
            </div>

            <button data-track="${index}" title="Select track">
                <i class="bi bi-play-circle"></i>
            </button>

        </div>

    `).join("");


    document.querySelectorAll("[data-track]").forEach(button => {

        button.addEventListener("click", () => {

            selectTrack(Number(button.dataset.track));

        });

    });

}


/* =========================================
   SELECT AUDIO TRACK
========================================= */

function selectTrack(index) {

    if (!tracks[index]) return;

    const previousTrack = state.currentTrack;

    state.currentTrack = index;

    const track = tracks[index];

    player.pause();

    player.currentTime = 0;

    if (state.connected && state.audioPlaying) {
        sendCommand("AUDIO_STOP");
    }

    state.audioPlaying = false;

    $("nowPlaying").textContent = track.name;

    $("audioTrackInfo").textContent =
        `Track ${track.id}`;

    $("audioProgress").style.width = "0%";

    $("audioCurrentTime").textContent = "0:00";

    $("audioDuration").textContent = "0:00";

    $("audioStatus").textContent = "IDLE";

    $("audioStatusText").textContent = "No audio playing";

    renderTracks();

    updatePlayIcon();

    if (previousTrack !== index) {
        toast(`Selected ${track.name}`);
    }
}


/* =========================================
   AUDIO PLAY / PAUSE
   MANUAL AUDIO WORKS INDEPENDENTLY
   FROM ROBOT MOVEMENT
========================================= */

function playAudio() {

    const track = tracks[state.currentTrack];

    if (!track) return;


    /* ESP32 + DFPLAYER MODE */

    if (state.connected) {

        if (state.audioPlaying) {

            if (sendCommand("AUDIO_PAUSE")) {

                state.audioPlaying = false;

                $("audioStatusText").textContent = "Audio paused";

            }

        } else {

            if (sendCommand("PLAY_TRACK", {
                track: track.id
            })) {

                state.audioPlaying = true;

                $("audioStatusText").textContent = track.name;

            }

        }

        updatePlayIcon();

        return;
    }


    /* BROWSER PREVIEW MODE */

    if (
        player.src &&
        player.src.endsWith(encodeURI(track.file)) &&
        !player.paused
    ) {

        player.pause();

    } else {

        player.src = track.file;

        player.play().catch(error => {

            console.error("Audio playback error:", error);

            toast(
                `Cannot play ${track.file}. Check your audio folder.`
            );

        });

    }

}

$("playAudio").addEventListener("click", playAudio);


/* =========================================
   AUDIO PREVIOUS / NEXT
========================================= */

$("prevTrack").addEventListener("click", () => {

    const index =
        (state.currentTrack - 1 + tracks.length) % tracks.length;

    selectTrack(index);

});

$("nextTrack").addEventListener("click", () => {

    const index =
        (state.currentTrack + 1) % tracks.length;

    selectTrack(index);

});


/* =========================================
   AUDIO PLAYER EVENTS
========================================= */

function updatePlayIcon() {

    $("playAudio").innerHTML = state.audioPlaying
        ? '<i class="bi bi-pause-fill"></i>'
        : '<i class="bi bi-play-fill"></i>';

    $("audioStatus").textContent =
        state.audioPlaying ? "PLAYING" : "IDLE";
}

player.addEventListener("play", () => {

    state.audioPlaying = true;

    updatePlayIcon();

    $("audioStatusText").textContent =
        tracks[state.currentTrack].name;

});

player.addEventListener("pause", () => {

    state.audioPlaying = false;

    updatePlayIcon();

});

player.addEventListener("ended", () => {

    state.audioPlaying = false;

    $("audioProgress").style.width = "0%";

    $("audioCurrentTime").textContent = "0:00";

    updatePlayIcon();

});

player.addEventListener("timeupdate", () => {

    const duration = player.duration || 0;

    const current = player.currentTime || 0;

    $("audioProgress").style.width =
        duration
            ? `${current / duration * 100}%`
            : "0%";

    $("audioCurrentTime").textContent =
        formatTime(current);

    $("audioDuration").textContent =
        formatTime(duration);

});

function formatTime(seconds) {

    if (!Number.isFinite(seconds)) return "0:00";

    const min = Math.floor(seconds / 60);

    const sec = Math.floor(seconds % 60);

    return `${min}:${String(sec).padStart(2, "0")}`;

}


/* =========================================
   AUDIO VOLUME
========================================= */

$("volumeRange").addEventListener("input", event => {

    const volume = Number(event.target.value);

    $("volumeValue").textContent = volume;

    if (state.connected) {

        sendCommand("SET_VOLUME", { volume });

    } else {

        player.volume = volume / 30;

    }

});


/* =========================================
   CHECKPOINT AUDIO ASSIGNMENTS
========================================= */

function loadAssignments() {

    try {

        const saved = localStorage.getItem("robotAssignments");

        if (saved) {

            const parsed = JSON.parse(saved);

            [1, 2, 3, 4, 5].forEach(cp => {

                if (
                    parsed[cp] !== undefined &&
                    [0, 1, 2, 3, 4].includes(Number(parsed[cp]))
                ) {
                    state.assignments[cp] = Number(parsed[cp]);
                }

            });

        }

    } catch (error) {

        console.error("Unable to load audio assignments:", error);

    }

}

function renderAssignments() {

    $("audioAssignments").innerHTML = [1, 2, 3, 4, 5].map(cp => `

        <div class="assignment-item">

            <strong>
                Checkpoint ${String(cp).padStart(2, "0")}
            </strong>

            <select data-assignment="${cp}">

                <option value="0"
                    ${state.assignments[cp] === 0 ? "selected" : ""}>
                    No Audio
                </option>

                ${tracks.map(track => `

                    <option
                        value="${track.id}"
                        ${state.assignments[cp] === track.id ? "selected" : ""}
                    >
                        ${escapeHTML(track.name)}
                    </option>

                `).join("")}

            </select>

        </div>

    `).join("");


    $("checkpointList").innerHTML = [1, 2, 3, 4, 5].map(cp => `

        <div class="checkpoint-row">

            <strong>
                CP ${String(cp).padStart(2, "0")}
            </strong>

            <span>IR Checkpoint ${cp}</span>

            <span>
                ${state.assignments[cp]
                    ? `Audio ${state.assignments[cp]}`
                    : "No Audio"}
            </span>

        </div>

    `).join("");

}


/* SAVE AUDIO ASSIGNMENTS */

$("saveAssignments").addEventListener("click", () => {

    document.querySelectorAll("[data-assignment]").forEach(select => {

        state.assignments[select.dataset.assignment] =
            Number(select.value);

    });


    localStorage.setItem(
        "robotAssignments",
        JSON.stringify(state.assignments)
    );


    if (state.connected) {

        sendCommand("SET_AUDIO_ASSIGNMENTS", {
            assignments: state.assignments
        });

    }


    renderAssignments();

    addLog(
        "Checkpoint audio assignments saved",
        "bi-music-note-list"
    );

    toast(
        state.connected
            ? "Audio assignments sent to ESP32."
            : "Audio assignments saved in browser."
    );

});


/* =========================================
   IR SENSOR MONITORING
========================================= */

function renderSensors(values = [0, 0, 0, 0, 0]) {

    $("sensorGrid").innerHTML = values.map((value, index) => {

        const active =
            value === true ||
            Number(value) === 1;

        return `

            <div class="sensor-card ${active ? "active" : ""}">

                <i class="bi bi-broadcast"></i>

                <strong>IR ${index + 1}</strong>

                <span>
                    ${active ? "ACTIVE" : "INACTIVE"}
                </span>

            </div>

        `;

    }).join("");

}

function updateSensors(values) {

    if (!Array.isArray(values) || values.length !== 5) {
        return;
    }

    renderSensors(values);

}


/* =========================================
   CHECKPOINT UPDATE
========================================= */

function updateCheckpoint(id) {

    if (!Number.isInteger(id) || id < 1 || id > 5) {
        return;
    }

    state.currentCheckpoint = id;

    $("currentCheckpoint").textContent =
        `CP ${String(id).padStart(2, "0")}`;

    renderCheckpoints();

    addLog(
        `Robot reached Checkpoint ${id}`,
        "bi-geo-alt"
    );

    const trackId = state.assignments[id];

    if (trackId) {

        $("audioStatusText").textContent =
            `Checkpoint ${id} audio assigned`;

    } else {

        $("audioStatusText").textContent =
            "No audio assigned to this checkpoint";

    }

}


/* =========================================
   CHECKPOINT PROGRESS UI
========================================= */

function renderCheckpoints() {

    const html = [1, 2, 3, 4, 5].map(cp => {

        const done = cp < state.currentCheckpoint;

        const current = cp === state.currentCheckpoint;

        return `

            <div class="progress-item ${done ? "done" : ""} ${current ? "current" : ""}">

                <div class="point">

                    <i class="bi ${
                        done
                            ? "bi-check-lg"
                            : "bi-geo-alt"
                    }"></i>

                </div>

                <strong>
                    CP ${String(cp).padStart(2, "0")}
                </strong>

                <small>
                    ${done
                        ? "Completed"
                        : current
                            ? "Current"
                            : "Pending"}
                </small>

            </div>

        `;

    }).join("");

    $("dashboardCheckpoints").innerHTML = html;

}


/* =========================================
   CLEAR ACTIVITY LOGS
========================================= */

$("clearLogs").addEventListener("click", () => {

    if (!confirm("Clear all activity logs?")) {
        return;
    }

    state.logs = [];

    renderLogs();

    toast("Activity logs cleared.");

});


/* =========================================
   INITIALIZATION
========================================= */

loadAssignments();

renderTracks();

renderAssignments();

renderSensors();

renderCheckpoints();

renderLogs();

updateRobotUI();

updateModeUI();

updateConnectionUI(false, false);

addLog(
    "Robot Smart Tawaf dashboard initialized",
    "bi-check-circle"
);

console.log("ROBOT SMART TAWAF SYSTEM READY");
