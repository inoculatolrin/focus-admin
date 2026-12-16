"use strict";
const el = id => document.getElementById(id);
const main = document.querySelector("main");
const note = text => { el("notice").textContent = text; };
const date = value => value ? new Date(value).toLocaleString("zh-TW") : "無紀錄";
const point = (lat, lon, accuracy) => lat == null ? "無位置" :
  lat + ", " + lon + "   ±" + Math.round(accuracy) + " 公尺";
let db, generation = 0, selection = 0;

function card(target, title, details) {
  const item = document.createElement("article");
  const name = document.createElement("strong");
  name.textContent = title;
  const body = document.createElement("p");
  body.textContent = details;
  item.append(name, body);
  el(target).append(item);
  return item;
}

let map, layers, devices = [];
const deviceName = d => d.display_name || d.name;
const editor = el("editor");
const fields = ["display_name", "owner_name", "model", "note"];
let editing;

function setSaving(busy) {
  el("save").disabled = el("cancel").disabled = busy;
  el("save").textContent = busy ? "儲存中…" : "儲存";
  for (const field of fields) el(field).readOnly = busy;
}

function editDevice(d) {
  editing = d.device_id;
  setSaving(false);
  el("editError").textContent = "";
  el("display_name").placeholder = d.name;
  for (const field of fields) el(field).value = d[field] || "";
  editor.showModal();
}

el("cancel").onclick = () => editor.close();
editor.oncancel = event => {
  if (el("save").disabled) event.preventDefault();
};
el("profile").onsubmit = async event => {
  event.preventDefault();
  if (el("save").disabled) return;
  const request = generation;
  const params = {p_device_id:editing};
  for (const field of fields) params["p_" + field] = el(field).value.trim();
  setSaving(true);
  el("editError").textContent = "";
  try {
    const {error} = await db.rpc("admin_update_device", params);
    if (request !== generation) return;
    if (error) {
      el("editError").textContent = error.code === "P0001" ?
        "儲存失敗，" + error.message : "儲存失敗，請確認管理權限、資料庫設定及網路連線。";
      return;
    }
  } catch {
    if (request === generation) el("editError").textContent = "儲存失敗，請檢查連線後重試。";
    return;
  } finally {
    if (request === generation) setSaving(false);
  }
  editor.close();
  await refresh(params.p_device_id);
};

function valid(lat, lon) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 &&
    Number.isFinite(lon) && Math.abs(lon) <= 180;
}

function addLinks(parent, d, includeView = false) {
  const {last_latitude:lat, last_longitude:lon} = d;
  if (!valid(lat, lon)) return;
  const coords = lat + "," + lon;
  const group = document.createElement("div");
  group.className = "links";
  function link(label, url) {
    const a = document.createElement("a");
    a.textContent = label;
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    group.append(a);
  }
  if (includeView) link("在地圖上看", "https://www.google.com/maps?q=" + coords);
  link("Google 導航", "https://www.google.com/maps/dir/?api=1&destination=" + coords);
  link("Apple 地圖", "https://maps.apple.com/?daddr=" + coords + "&dirflg=d");
  link("高德導航", "https://uri.amap.com/navigation?to=" + lon + "," + lat + "," +
    encodeURIComponent(deviceName(d)) + "&mode=car&coordinate=wgs84&callnative=1");
  parent.append(group);
}

function drawMap(device, rows) {
  const status = el("mapStatus");
  try {
    if (!window.L || !el("mapStyle").sheet) throw Error();
    el("map").hidden = false;
    if (!map) {
      map = L.map("map", {zoomControl:false});
      L.control.zoom({zoomInTitle:"放大",zoomOutTitle:"縮小"}).addTo(map);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom:19, referrerPolicy:"strict-origin-when-cross-origin",
        attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      layers = L.layerGroup().addTo(map);
    }
    layers.clearLayers();
    map.invalidateSize();
    const points = [];
    if (device) {
      for (const row of [...rows].reverse()) {
        if (valid(row.latitude,row.longitude)) points.push([row.latitude,row.longitude]);
      }
      status.textContent = deviceName(device) + " ・" + (points.length ? "軌跡共 " + points.length + " 點" : "尚無有效定位紀錄");
      if (points.length > 1) L.polyline(points,{color:"#1261ac",weight:4}).addTo(layers);
      for (const pt of points) {
        L.circleMarker(pt,{radius:5,color:"#101c24",weight:2,fillColor:"#66e4cc",fillOpacity:1}).addTo(layers);
      }
    } else {
      for (const d of devices) {
        if (!valid(d.last_latitude,d.last_longitude)) continue;
        const pt = [d.last_latitude,d.last_longitude];
        points.push(pt);
        if (Number.isFinite(d.last_accuracy_m) && d.last_accuracy_m > 0) {
          L.circle(pt,{radius:d.last_accuracy_m,interactive:false}).addTo(layers);
        }
        const popup = document.createElement("div");
        popup.textContent = deviceName(d) + " ・定位時間 " + date(d.last_recorded_at);
        addLinks(popup,d);
        L.marker(pt,{alt:"裝置位置"}).bindPopup(popup,{maxWidth:220}).addTo(layers);
      }
      status.textContent = points.length ? "最新位置 ・" + points.length + " 台裝置" : "尚無裝置位置";
    }
    if (points.length) map.fitBounds(points,{padding:[36,48],maxZoom:16,animate:false});
    else map.setView([23.7,121],7);
  } catch {
    el("map").hidden = true;
    status.textContent = "地圖無法載入，請檢查網路連線後重新載入頁面。";
  }
}

el("all").onclick = () => {
  selection++;
  el("heading").textContent = "最近 50 筆位置";
  el("history").textContent = "請選擇裝置";
  drawMap();
};

function reset() {
  if (editor.open) editor.close();
  el("profile").reset();
  devices = [];
  if (map) map.remove();
  map = layers = null;
  el("mapStatus").textContent = "";
  generation++;
  selection++;
  el("devices").replaceChildren();
  el("history").replaceChildren();
  el("heading").textContent = "最近 50 筆位置";
  main.hidden = true;
  el("login").hidden = false;
}

async function showHistory(device) {
  const request = ++selection;
  el("heading").textContent = deviceName(device) + " ・最近 50 筆";
  el("history").textContent = "讀取中…";
  const {data, error} = await db.from("locations")
    .select("latitude,longitude,accuracy_m,recorded_at,trigger")
    .eq("device_id", device.device_id).order("recorded_at", {ascending:false}).limit(50);
  if (request !== selection) return;
  el("history").textContent = error ? "無法讀取紀錄" : data.length ? "" : "尚無紀錄";
  if (error) drawMap();
  else {
    drawMap(device, data);
    if (!el("map").hidden && data.length) el("mapStatus").scrollIntoView({block:"start"});
  }
  if (!error) for (const row of data) {
    card("history", date(row.recorded_at), point(row.latitude,row.longitude,row.accuracy_m)
      + "\n" + (row.trigger === "manual" ? "手動回傳" : "定時回傳"));
  }
}

async function refresh(savedId) {
  devices = [];
  if (layers) layers.clearLayers();
  el("mapStatus").textContent = "";
  const request = ++generation;
  selection++;
  el("devices").replaceChildren();
  el("heading").textContent = "最近 50 筆位置";
  el("history").textContent = "請選擇裝置";
  note("讀取中…");
  let data;
  try {
    const result = await db.from("devices").select("*").order("updated_at",{ascending:false});
    if (result.error) throw result.error;
    data = result.data;
  } catch {
    if (request === generation) note((savedId ? "已儲存，但清單" : "") + "讀取失敗，請重新整理或重新登入。");
    return;
  }
  if (request !== generation) return;

  note((savedId ? "已儲存 ・" : "") + data.length + " 台裝置 ・時間依本機時區顯示");
  devices = data;
  drawMap();
  for (const d of data) {
    const item = card("devices", deviceName(d),
      point(d.last_latitude,d.last_longitude,d.last_accuracy_m) +
      "\n定位　" + date(d.last_recorded_at) + "\n回傳　" + date(d.updated_at));
    const code = document.createElement("small");
    code.textContent = " ・" + d.device_id.slice(0,8) + (savedId === d.device_id ? " ・已儲存" : "");
    const details = item.querySelector("p");
    details.before(code);
    const profile = [
      d.owner_name && "使用者　" + d.owner_name,
      d.model && "型號　" + d.model,
      d.note && "備註　" + d.note
    ].filter(Boolean);
    if (profile.length) details.textContent = profile.join("\n") + "\n" + details.textContent;
    const edit = document.createElement("button");
    edit.textContent = "編輯";
    edit.onclick = () => editDevice(d);
    const button = document.createElement("button");
    button.textContent = "查看紀錄";
    button.onclick = () => showHistory(d);
    addLinks(item,d,true);
    item.append(button, edit);
  }
}

el("login").onsubmit = async event => {
  event.preventDefault();
  if (!db) return;
  el("submit").disabled = true;
  try {
    const {error} = await db.auth.signInWithPassword({
      email:el("email").value.trim(), password:el("password").value
    });
    if (error) return note("登入失敗，請確認帳號與密碼。");
    const result = await db.rpc("is_focus_admin");
    if (result.data !== true) {
      await db.auth.signOut();
      return note("無管理權限或後台尚未設定。");
    }
    main.hidden = false;
    el("login").hidden = true;
    await refresh();
  } catch {
    reset();
    note("連線失敗，請稍後重試。");
  } finally {
    el("password").value = "";
    el("submit").disabled = false;
  }
};
el("reload").onclick = () => refresh();
el("logout").onclick = async () => {
  reset();
  note("已清除畫面");
  await db.auth.signOut();
  location.reload();
};
try {
  const config = window.focusConfig;
  if (!config.anonKey || new URL(config.url).protocol !== "https:") throw Error();
  db = window.supabase.createClient(config.url, config.anonKey,
    {auth:{persistSession:false,detectSessionInUrl:false}});
  db.auth.onAuthStateChange(event => { if (event === "SIGNED_OUT") reset(); });
  el("submit").disabled = false;
  note("請登入管理員帳號");
} catch {
  note("請確認 config.js 設定與 CDN 連線。");
}
