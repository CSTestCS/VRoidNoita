-- Minimal mock of the Noita Lua API to run mods/vroid_avatar/init.lua outside the game.
-- usage: luajit tests/noita_mock.lua <noita_data_root> <mod_dir> <out_shader> [avatar_data.lua]
local DATA_ROOT, MOD_DIR, OUT_SHADER, AVATAR_FILE = arg[1], arg[2], arg[3], arg[4]

local overrides = {}
local function resolve(path)
  if path:sub(1, 5) == "data/" then return DATA_ROOT .. "/" .. path end
  local m = path:match("^mods/vroid_avatar/(.*)$")
  if m then
    if m == "files/avatar_data.lua" and AVATAR_FILE then return AVATAR_FILE end
    return MOD_DIR .. "/" .. m
  end
  return path
end
local function readfile(p) local f = io.open(p, "rb"); if not f then return nil end local s = f:read("*a"); f:close(); return s end

-- Noita only reads files with known extensions through its virtual file system (.glsl fails in game)
local READABLE = { lua = true, xml = true, frag = true, vert = true, csv = true, txt = true }
function ModTextFileGetContent(p)
  if overrides[p] then return overrides[p] end
  local ext = p:match("%.([%w_]+)$")
  if not READABLE[ext or ""] then print("Lua error - ModTextFileGetContent: file cannot be read: " .. p); return nil end
  return readfile(resolve(p))
end
function ModTextFileSetContent(p, s) overrides[p] = s end
-- reads the PNG header to report the size, like the game does
function ModImageMakeEditable(p, w, h)
  local data = readfile(resolve(p))
  if not data or data:sub(2, 4) ~= "PNG" then return 0, 0, 0 end
  local function u32(o) local a, b, c, d = data:byte(o, o + 3); return ((a * 256 + b) * 256 + c) * 256 + d end
  return 1, u32(17), u32(21)
end
local loaded = {}
function dofile_once(p) if loaded[p] == nil then loaded[p] = dofile(resolve(p)) or true end return loaded[p] end
local real_dofile = dofile
function dofile(p) return real_dofile(resolve(p)) end
local real_print = print

-- world state
FRAME = 0
local P = { id = 7, x = 100, y = 200, anim = "stand", aim = 1, alpha = 1, armalpha = 1, held = true, wand_ang = 0, hox = os.getenv("LEGACY_SAVE") and -3 or 0, hoy = os.getenv("LEGACY_SAVE") and -4 or 0 }
PARAMS, TEXPARAMS, PRINTS = {}, {}, {}
function print(...) local t = {} for i = 1, select("#", ...) do t[#t+1] = tostring(select(i, ...)) end PRINTS[#PRINTS+1] = table.concat(t, " "); real_print("[game] " .. PRINTS[#PRINTS]) end
function GamePrint(s) print("GamePrint: " .. s) end
function GameGetFrameNum() return FRAME end
function ModSettingGet(id) return nil end
function EntityGetWithTag(t) if t == "player_unit" then return { P.id } end return {} end
function EntityGetComponentIncludingDisabled(e, ty, tag)
  if e == P.id and ty == "SpriteComponent" then return { 100, 101 } end
  if e == 50 and ty == "SpriteComponent" then return { 200 } end
  return {}
end
function EntityGetComponent(e, ty, tag) if e == P.id and ty == "SpriteComponent" then return { 100 } end return {} end
function EntityGetFirstComponentIncludingDisabled(e, ty) if ty == "ControlsComponent" then return 300 elseif ty == "Inventory2Component" then return 301 elseif ty == "HotspotComponent" then return 302 end end
function EntityGetIsAlive(e) return e == 60 end
function ComponentGetValue2(c, f)
  if f == "alpha" then return (c == 200) and P.armalpha or P.alpha end
  if f == "rect_animation" then return P.anim end
  if f == "mAimingVector" then return P.aim, 0 end
  if f == "mActiveItem" then return P.held and 60 or 0 end
  if f == "offset" then return P.hox, P.hoy end
end
function ComponentSetValue2(c, f, v, w) if f == "offset" then P.hox, P.hoy = v, w; return end if f == "alpha" then if c == 200 then P.armalpha = v else P.alpha = v end end end
local children = os.getenv("LEGACY_SAVE") and { 50 } or { 50, 51 }
function EntityGetAllChildren(e) if e == P.id then return children end end
function EntityGetName(e) if e == 50 then return "arm_r" elseif e == 51 or e == 52 then return "cape" end return "" end
function EntityHasTag(e, t) return false end
function EntityKill(e) for i, c in ipairs(children) do if c == e then table.remove(children, i) end end; P.cape_killed = true end
function EntityLoad(f) P.cape_loaded = (P.cape_loaded or 0) + 1; return 52 end
function EntitySetName() end
function EntityAddChild(p, c) children[#children+1] = c end
-- arm root follows the right_arm_root hotspot (+ offset unless HOTSPOT_BROKEN), the wand orbits it
local function arm_root_pos()
  local k = os.getenv("HOTSPOT_BROKEN") and 0 or 1
  return P.x + P.aim * (1 + k * P.hox), P.y - 6 + k * (P.hoy - 0)
end
function EntityGetTransform(e)
  if e == 50 then local x, y = arm_root_pos(); return x, y, 0, 1, 1 end
  if e == 60 then local x, y = arm_root_pos(); return x + P.aim * 5 * math.cos(P.wand_ang or 0), y + 5 * math.sin(P.wand_ang or 0), 0, 1, 1 end
  return P.x, P.y, 0, P.aim, 1
end
function GameGetCameraPos() return P.x, P.y - 20 end
function GameGetCameraBounds() return P.x - 213.5, P.y - 141, 427, 242 end
function MagicNumbersGetValue(k) if k == "VIRTUAL_RESOLUTION_X" then return "427" elseif k == "VIRTUAL_RESOLUTION_Y" then return "242" end end
function GameSetPostFxParameter(n, x, y, z, w) PARAMS[n] = { x, y, z, w } end
function GameSetPostFxTextureParameter(n, f, a, b, c) TEXPARAMS[n] = f end

-- dump the shader parameters of the current frame as JSON (used by tests/shader_harness.js)
function dump_params()
  local f = io.open(os.getenv("DUMP_PARAMS"), "w")
  local px, py = EntityGetTransform(P.id)
  local parts = {}
  for k, v in pairs(PARAMS) do parts[#parts+1] = string.format('"%s":[%f,%f,%f,%f]', k, v[1], v[2], v[3], v[4]) end
  f:write('{"player":[' .. px .. ',' .. py .. '],' .. table.concat(parts, ",") .. '}')
  f:close()
end
real_dofile(MOD_DIR .. "/init.lua")
assert(SHADER_PATCHED, "shader not patched")
local f = io.open(OUT_SHADER, "wb"); f:write(overrides["data/shaders/post_final.frag"]); f:close()
real_print("patched shader written to " .. OUT_SHADER)

if AVATAR_FILE then
  OnWorldInitialized()
  OnPlayerSpawned(P.id)
  local seq = { { "stand", 30 }, { "walk", 40 }, { "jump_up", 10 }, { "jump_fall", 20 }, { "walk_backwards", 20 }, { "kick", 20 }, { "fly_idle", 10 }, { "aim_up", 20 }, { "empty", 20 } }
  for _, s in ipairs(seq) do
    P.anim = s[1]
    if s[1] == "aim_up" then P.anim = "stand"; P.aim = 1; P.wand_ang = -1.2 end
    if s[1] == "empty" then P.anim = "stand"; P.held = false end
    for i = 1, s[2] do
      FRAME = FRAME + 1
      if s[1] == "walk" then P.x = P.x + 1 end
      if s[1] == "jump_fall" then P.y = P.y + 3 end
      if s[1] == "walk_backwards" then P.aim = -1; P.x = P.x + 1 end
      OnWorldPostUpdate()
    end
    local function fmt(n) local p = PARAMS[n]; if not p then return "nil" end return string.format("%.2f %.2f %.2f %.2f", p[1], p[2], p[3], p[4]) end
    if os.getenv("DUMP_AT") == s[1] then DUMP_NOW = true end
    if DUMP_NOW and os.getenv("DUMP_PARAMS") and not DUMPED then DUMPED = true; dump_params() end
    real_print(string.format("%-15s cfg=[%s] l0=[%s] uv0=[%s] sway1=[%s] pw=[%s] armxf=[%s] armmisc=[%s] hot=%.1f,%.1f", s[1], fmt("vroid_cfg"), fmt("vroid_l0_rect"), fmt("vroid_l0_uv"), fmt("vroid_sway1"), fmt("vroid_pw"), fmt("vroid_arm_xf"), fmt("vroid_arm_misc"), P.hox, P.hoy))
  end
  assert(TEXPARAMS.vroid_tex, "texture not bound")
  assert(P.alpha == 0, "player sprite not hidden")
  assert(P.armalpha == 0, "arm not hidden")
  assert(P.cape_killed or os.getenv("LEGACY_SAVE"), "cape not removed")
  -- pause menu: the vanilla wizard must come back (that is what gets saved)
  OnPausedChanged(true, false)
  assert(P.alpha == 1 and P.armalpha == 1, "wizard not restored on pause")
  assert(P.hox == 0 and P.hoy == 0, "wand anchor not restored on pause")
  assert(P.cape_loaded == 1, "cape not restored on pause")
  assert(PARAMS.vroid_cfg[1] == 0, "avatar still drawn while paused")
  OnPausedChanged(false, false)
  FRAME = FRAME + 30
  OnWorldPostUpdate()
  assert(P.alpha == 0 and PARAMS.vroid_cfg[1] == 1, "avatar not back after unpausing")
  -- inventory pause must not touch anything
  OnPausedChanged(true, true)
  assert(P.alpha == 0, "inventory pause restored the wizard")
  OnPausedChanged(false, true)
  for _, p in ipairs(PRINTS) do assert(not p:find("error"), "runtime error printed: " .. p) end
  real_print("runtime simulation OK")
end

if AVATAR_FILE and os.getenv("DUMP_PARAMS") and not DUMPED then dump_params() end
