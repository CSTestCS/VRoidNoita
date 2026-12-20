-- VRoid Avatar for Noita
-- Replaces the look of the player with a high-resolution pre-rendered 3D avatar.
--
-- How it works:
--  * The vanilla player sprite keeps running (so every animation event, sound, kick and throw
--    behaves exactly like in vanilla) but is made fully transparent.
--  * The avatar frames are packed into files/avatar_atlas.png by the VRoid Noita Converter.
--  * data/shaders/post_final.frag is patched to draw the current avatar frame in world space.
--    That shader runs once per *screen* pixel, so the avatar is drawn at full monitor resolution
--    instead of Noita's low virtual resolution, and it still receives the game's lighting and fog.
--  * Hair and skirt-like parts are separate layers that sway with the player's movement (like the cape).

dofile_once( "data/scripts/lib/utilities.lua" )

local MOD_ID = "vroid_avatar"
local BASE = "mods/" .. MOD_ID .. "/"
local TAG = "[" .. MOD_ID .. "] "

-- =====================================================================================================
-- shader patch (runs during mod init, while ModTextFile* functions are available)
-- =====================================================================================================

local function insert_before( src, anchors, text )
	for _, anchor in ipairs( anchors ) do
		local i = string.find( src, anchor, 1, true )
		if i then
			return string.sub( src, 1, i - 1 ) .. text .. string.sub( src, i ), true
		end
	end
	return src, false
end

local function patch_shader()
	local path = "data/shaders/post_final.frag"
	local src = ModTextFileGetContent( path )
	if src == nil or src == "" then
		print( TAG .. "ERROR: could not read " .. path )
		return false
	end
	if string.find( src, "vroid_sample(", 1, true ) and string.find( src, "vroid_c =", 1, true ) then
		return true -- already patched
	end

	-- note: Noita's file system only reads known extensions (.frag works, .glsl does not)
	local header    = ModTextFileGetContent( BASE .. "files/shader/header.frag" )
	local composite = ModTextFileGetContent( BASE .. "files/shader/composite.frag" )
	local emissive  = ModTextFileGetContent( BASE .. "files/shader/emissive.frag" ) or ""
	if type( header ) ~= "string" or not string.find( header, "vroid_sample", 1, true )
		or type( composite ) ~= "string" or not string.find( composite, "vroid_sample", 1, true ) then
		print( TAG .. "ERROR: could not read the mod's shader files in files/shader/. Reinstall the mod with VRoidNoita.exe. Avatar disabled." )
		return false
	end

	local ok1, ok2
	src, ok1 = insert_before( src, { "void main()", "void main(" }, header )
	src, ok2 = insert_before( src, {
		"// apply the lighting to the foreground",
		"if (ENABLE_LIGHTING)\n\t\tcolor_fg.rgb *= lights;",
		"color_fg.rgb *= lights;",
	}, composite )
	if not ( ok1 and ok2 ) then
		print( TAG .. "ERROR: post_final.frag has an unexpected layout (another mod may have replaced it). Avatar disabled." )
		return false
	end
	src = insert_before( src, { "// combine foreground and background", "if( color_fg.a == 0.0 )" }, emissive )

	ModTextFileSetContent( path, src )
	return true
end

SHADER_PATCHED = patch_shader()

-- =====================================================================================================
-- avatar data
-- =====================================================================================================

local AVATAR = nil
do
	local ok, data = pcall( dofile_once, BASE .. "files/avatar_data.lua" )
	if ok and type( data ) == "table" and data.anims then
		AVATAR = data
	else
		print( TAG .. "ERROR: files/avatar_data.lua missing or invalid. Run the VRoid Noita Converter to install an avatar." )
	end
end

-- Register the atlas with the ModImage system during init (only possible here). Other mods that pass
-- images to post_final.frag do this; it also tells us whether the PNG could be loaded at all.
ATLAS_OK = false
if AVATAR and ModImageMakeEditable then
	local ok, id, w, h = pcall( ModImageMakeEditable, AVATAR.atlas, 0, 0 )
	if ok and id and id ~= 0 then
		ATLAS_OK = true
		print( TAG .. "atlas loaded: " .. tostring( AVATAR.atlas ) .. " " .. tostring( w ) .. "x" .. tostring( h ) )
		if w ~= AVATAR.atlas_w or h ~= AVATAR.atlas_h then
			print( TAG .. "WARNING: atlas size " .. tostring( w ) .. "x" .. tostring( h ) .. " does not match avatar_data.lua (" .. tostring( AVATAR.atlas_w ) .. "x" .. tostring( AVATAR.atlas_h ) .. "). Reinstall with VRoidNoita.exe." )
		end
	else
		print( TAG .. "ERROR: could not load " .. tostring( AVATAR.atlas ) .. " (" .. tostring( id ) .. "). Reinstall with VRoidNoita.exe." )
	end
end

-- Noita player animation -> avatar slot
local NOITA_TO_SLOT = {
	stand = "idle", lower_head = "idle", raise_head = "idle", idle_hold = "idle", move_item = "idle",
	move_item_stash = "idle", grab_item = "idle", intro_stand_up = "idle",
	walk = "walk", run = "run", burn = "run",
	walk_backwards = "walk_back",
	jump_up = "jump", rise = "jump",
	jump_fall = "fall",
	land = "land", land_NOEVENT = "land",
	fly_idle = "fly", fly_move = "fly_move",
	swim_idle = "swim", swim_move = "swim_move", swim = "swim_move",
	knockback = "hurt", hurt = "hurt", hurt_swim = "hurt", hurt_fly = "hurt", cough = "hurt",
	attack = "kick", kick = "kick", kick_alt = "kick", kick_crouched = "kick", kick_alt_crouched = "kick",
	telekinesis_throw = "throw", telekinesis_throw_crouched = "throw",
	throw = "throw", throw_old = "throw", throw_small = "throw", throw_item = "throw", throw_crouched = "throw",
	telekinesis_grab_start = "throw", telekinesis_grab_start_crouched = "throw",
	eat = "eat",
	crouch = "crouch", stand_crouched = "crouch", intro_sleep = "crouch",
	walk_crouched = "crouch_walk", run_crouched = "crouch_walk", walk_backwards_crouched = "crouch_walk",
	slide = "slide", slide_end = "slide", slide_crouched = "slide", slide_end_crouched = "slide",
	slide_start = "slide", slide_start_crouched = "slide",
	push_start = "push", push = "push",
}

-- what to use when the converter did not produce a slot: { fallback_slot, play_reversed }
local SLOT_FALLBACK = {
	walk_back = { "walk", true },
	run = { "walk" }, walk = { "idle" },
	jump = { "fall" }, fall = { "jump" }, land = { "idle" },
	fly = { "fall" }, fly_move = { "fly" },
	swim = { "fly" }, swim_move = { "swim" },
	kick = { "idle" }, throw = { "idle" }, hurt = { "idle" }, eat = { "idle" },
	crouch = { "idle" }, crouch_walk = { "crouch" }, slide = { "crouch" }, push = { "walk" },
}

local function resolve_slot( slot )
	local reversed = false
	local guard = 0
	while AVATAR and AVATAR.anims[ slot ] == nil and guard < 10 do
		local fb = SLOT_FALLBACK[ slot ]
		if fb == nil then break end
		slot = fb[1]
		if fb[2] then reversed = not reversed end
		guard = guard + 1
	end
	if AVATAR and AVATAR.anims[ slot ] == nil then
		slot = "idle"
		if AVATAR.anims[ slot ] == nil then
			for k, _ in pairs( AVATAR.anims ) do slot = k break end
		end
	end
	return slot, reversed
end

-- =====================================================================================================
-- settings
-- =====================================================================================================

local S = {}
local settings_frame = -1000

local function setting( id, default )
	local v = ModSettingGet( MOD_ID .. "." .. id )
	if v == nil then return default end
	return v
end

local function refresh_settings()
	local f = GameGetFrameNum()
	if f - settings_frame < 30 and f >= settings_frame then return end
	settings_frame = f
	S.enabled       = setting( "enabled", true )
	S.height        = tonumber( setting( "avatar_height", AVATAR and AVATAR.default_height or 18 ) ) or 18
	S.y_offset      = tonumber( setting( "y_offset", 0 ) ) or 0
	S.on_top        = not setting( "world_in_front", false )
	S.emissive      = ( tonumber( setting( "self_illumination", 35 ) ) or 35 ) / 100
	S.sway          = ( tonumber( setting( "sway_strength", 100 ) ) or 100 ) / 100
	S.anim_speed    = ( tonumber( setting( "anim_speed", 100 ) ) or 100 ) / 100
	S.hide_cape     = setting( "hide_cape", true )
	S.hide_arm      = setting( "hide_arm", true )
	S.invert_facing = setting( "invert_facing", false )
	S.swap_rb       = setting( "swap_red_blue", true )
	S.flip_v        = setting( "flip_vertical", false )
	S.debug         = setting( "debug_box", false )
	S.opacity       = ( tonumber( setting( "opacity", 100 ) ) or 100 ) / 100
end

-- =====================================================================================================
-- player helpers
-- =====================================================================================================

local function get_player()
	local players = EntityGetWithTag( "player_unit" )
	if players and #players > 0 then return players[1] end
	return nil
end

local function set_sprite_alpha( entity, alpha )
	local comps = EntityGetComponentIncludingDisabled( entity, "SpriteComponent", "character" ) or {}
	for _, c in ipairs( comps ) do
		if ComponentGetValue2( c, "alpha" ) ~= alpha then
			ComponentSetValue2( c, "alpha", alpha )
		end
	end
end

local function set_arm_alpha( player, alpha )
	for _, child in ipairs( EntityGetAllChildren( player ) or {} ) do
		if EntityGetName( child ) == "arm_r" or EntityHasTag( child, "player_arm_r" ) then
			for _, c in ipairs( EntityGetComponentIncludingDisabled( child, "SpriteComponent" ) or {} ) do
				if ComponentGetValue2( c, "alpha" ) ~= alpha then
					ComponentSetValue2( c, "alpha", alpha )
				end
			end
		end
	end
end

local function find_cape( player )
	for _, child in ipairs( EntityGetAllChildren( player ) or {} ) do
		if EntityGetName( child ) == "cape" then return child end
	end
	return nil
end

local cape_removed_by_us = {}

local function update_cape( player )
	local cape = find_cape( player )
	if S.hide_cape and S.enabled then
		if cape then
			EntityKill( cape )
			cape_removed_by_us[ player ] = true
		end
	elseif cape == nil and cape_removed_by_us[ player ] then
		local x, y = EntityGetTransform( player )
		local new_cape = EntityLoad( "data/entities/verlet_chains/cape/cape.xml", x, y )
		if new_cape and new_cape ~= 0 then
			EntitySetName( new_cape, "cape" )
			EntityAddChild( player, new_cape )
		end
		cape_removed_by_us[ player ] = nil
	end
end

local function get_character_animation( player )
	local comps = EntityGetComponent( player, "SpriteComponent", "character" ) or {}
	for _, c in ipairs( comps ) do
		local a = ComponentGetValue2( c, "rect_animation" )
		if a and a ~= "" then return a end
	end
	return "stand"
end

local function get_facing( player )
	local facing = 1
	local controls = EntityGetFirstComponentIncludingDisabled( player, "ControlsComponent" )
	local got = false
	if controls then
		local ax = ComponentGetValue2( controls, "mAimingVector" )
		if type( ax ) == "number" and math.abs( ax ) > 0.001 then
			facing = ax < 0 and -1 or 1
			got = true
		end
	end
	if not got then
		local _, _, _, sx = EntityGetTransform( player )
		if sx and sx < 0 then facing = -1 end
	end
	if S.invert_facing then facing = -facing end
	return facing
end

-- =====================================================================================================
-- per frame state
-- =====================================================================================================

local state = {
	anim = nil, anim_start = 0,
	last_x = nil, last_y = nil, vx = 0, vy = 0,
	sway = { { x = 0, y = 0, vx = 0, vy = 0 }, { x = 0, y = 0, vx = 0, vy = 0 } },
	texture_bound = false,
	was_visible = false,
}

local function bind_texture()
	if not AVATAR then return end
	if GameSetPostFxTextureParameter == nil then
		print( TAG .. "ERROR: this Noita version has no GameSetPostFxTextureParameter. Please update the game." )
		return
	end
	-- 1 = BILINEAR filtering, 1 = CLAMP_TO_EDGE wrapping (see data/scripts/lib/utilities.lua)
	GameSetPostFxTextureParameter( "vroid_tex", AVATAR.atlas, 1, 1, false )
	state.texture_bound = true
end

-- The visible world rectangle: the camera is centered and shows VIRTUAL_RESOLUTION_X x _Y world pixels
-- (same method as other mods that draw world-positioned effects in post_final.frag).
local function get_camera_rect()
	local camx, camy = GameGetCameraPos()
	local vw = MagicNumbersGetValue and tonumber( MagicNumbersGetValue( "VIRTUAL_RESOLUTION_X" ) ) or nil
	local vh = MagicNumbersGetValue and tonumber( MagicNumbersGetValue( "VIRTUAL_RESOLUTION_Y" ) ) or nil
	if vw and vh and vw > 0 and vh > 0 and camx then
		return camx - vw / 2, camy - vh / 2, vw, vh
	end
	return GameGetCameraBounds()
end

local function disable_avatar()
	GameSetPostFxParameter( "vroid_cfg", 0, 0, 0, 0 )
	state.was_visible = false
end

local function step_spring( s, tx, ty, dt )
	local k, d = 140.0, 14.0
	s.vx = s.vx + ( ( tx - s.x ) * k - s.vx * d ) * dt
	s.vy = s.vy + ( ( ty - s.y ) * k - s.vy * d ) * dt
	s.x = s.x + s.vx * dt
	s.y = s.y + s.vy * dt
end

local function clamp( v, a, b ) if v < a then return a elseif v > b then return b end return v end

local function layer_rect( fr, base, ax, ay, scale, facing, aw, ah )
	local x, y, w, h, ox, oy = fr[base], fr[base+1], fr[base+2], fr[base+3], fr[base+4], fr[base+5]
	if w == nil or w <= 0 or h <= 0 then
		return 0, 0, 0, 0, 0, 0, 0, 0
	end
	local y0 = ay + oy * scale
	local y1 = y0 + h * scale
	local v0, v1 = y / ah, ( y + h ) / ah
	if facing >= 0 then
		local x0 = ax + ox * scale
		return x0, y0, x0 + w * scale, y1, x / aw, v0, ( x + w ) / aw, v1
	else
		local x1 = ax - ox * scale
		return x1 - w * scale, y0, x1, y1, ( x + w ) / aw, v0, x / aw, v1
	end
end

local function update_avatar()
	if not AVATAR or not SHADER_PATCHED then return end
	refresh_settings()

	local player = get_player()
	if not player or not S.enabled then
		if state.was_visible then disable_avatar() end
		if player and not S.enabled then
			set_sprite_alpha( player, 1 )
			set_arm_alpha( player, 1 )
			update_cape( player )
		end
		return
	end

	if not state.texture_bound or GameGetFrameNum() % 300 == 0 then bind_texture() end

	set_sprite_alpha( player, 0 )
	set_arm_alpha( player, S.hide_arm and 0 or 1 )
	if GameGetFrameNum() % 30 == 0 then update_cape( player ) end

	local px, py = EntityGetTransform( player )
	local dt = 1 / 60

	-- velocity from position deltas (robust for all movement types), ignore teleports
	if state.last_x then
		local dx, dy = px - state.last_x, py - state.last_y
		if math.abs( dx ) < 30 and math.abs( dy ) < 30 then
			state.vx = state.vx + ( dx / dt - state.vx ) * 0.35
			state.vy = state.vy + ( dy / dt - state.vy ) * 0.35
		end
	end
	state.last_x, state.last_y = px, py

	-- animation
	local noita_anim = get_character_animation( player )
	if noita_anim ~= state.anim then
		state.anim = noita_anim
		state.anim_start = GameGetFrameNum()
	end
	local slot, reversed = resolve_slot( NOITA_TO_SLOT[ noita_anim ] or "idle" )
	local anim = AVATAR.anims[ slot ]
	if not anim or not anim.frames or #anim.frames == 0 then
		disable_avatar()
		return
	end
	local n = #anim.frames
	local t = ( GameGetFrameNum() - state.anim_start ) / 60 * S.anim_speed
	local idx = math.floor( t * ( anim.fps or 15 ) )
	if anim.loop then idx = idx % n else idx = math.min( idx, n - 1 ) end
	if reversed then idx = n - 1 - idx end
	local fr = anim.frames[ idx + 1 ]

	-- placement
	local facing = get_facing( player )
	local scale = S.height / AVATAR.height_px -- world units per atlas pixel
	local ax = px
	local ay = py + ( AVATAR.foot_offset or 3 ) + S.y_offset
	local aw, ah = AVATAR.atlas_w, AVATAR.atlas_h

	local r0 = { layer_rect( fr, 1, ax, ay, scale, facing, aw, ah ) }
	local r1 = { layer_rect( fr, 7, ax, ay, scale, facing, aw, ah ) }
	local r2 = { layer_rect( fr, 13, ax, ay, scale, facing, aw, ah ) }

	-- physics layers: spring towards a displacement opposite to the movement that was not already baked in
	local baked_vx = ( anim.vx or 0 ) * S.height * facing
	local baked_vy = ( anim.vy or 0 ) * S.height
	local rel_vx = state.vx - baked_vx
	local rel_vy = state.vy - baked_vy
	local max_sway = S.height * 0.22 * S.sway
	local tx = clamp( -rel_vx * 0.045 * S.sway * S.height / 18, -max_sway, max_sway )
	local ty = clamp( -rel_vy * 0.025 * S.sway * S.height / 18, -max_sway, max_sway * 0.5 )
	step_spring( state.sway[1], tx, ty, dt )
	step_spring( state.sway[2], tx * 0.6, ty * 0.6, dt )

	local function sway_params( r, pivot_px, s )
		if r[3] <= r[1] then return 0, 0, 0, 0 end
		-- the layer hangs from its attachment bone (head / hips), or from its top edge if that is lower
		local pivot = r[2]
		if pivot_px ~= nil then pivot = math.max( pivot, ay + pivot_px * scale ) end
		pivot = math.min( pivot, r[4] - 0.5 )
		local len = math.max( 0.5, r[4] - pivot )
		-- short dangling parts (a shirt hem, a ribbon) barely move, long hair and skirts move fully
		local k = clamp( len / ( S.height * 0.25 ), 0, 1 )
		return s.x * k, s.y * k, pivot, len
	end
	local s1x, s1y, s1p, s1l = sway_params( r1, fr[19], state.sway[1] )
	local s2x, s2y, s2p, s2l = sway_params( r2, fr[20], state.sway[2] )

	-- bounds of all layers, padded by the sway amount
	local bx0, by0, bx1, by1 = math.huge, math.huge, -math.huge, -math.huge
	for _, r in ipairs( { r0, r1, r2 } ) do
		if r[3] > r[1] then
			bx0 = math.min( bx0, r[1] ); by0 = math.min( by0, r[2] )
			bx1 = math.max( bx1, r[3] ); by1 = math.max( by1, r[4] )
		end
	end
	if bx0 == math.huge then
		disable_avatar()
		return
	end
	local pad = max_sway + 1
	bx0, by0, bx1, by1 = bx0 - pad, by0 - pad, bx1 + pad, by1 + pad

	GameSetPostFxParameter( "vroid_cfg", 1, S.on_top and 1 or 0, S.emissive, scale )
	local cx, cy, cw, ch = get_camera_rect()
	GameSetPostFxParameter( "vroid_cam", cx, cy, cw, ch )
	GameSetPostFxParameter( "vroid_misc", S.swap_rb and 1 or 0, S.flip_v and 1 or 0, S.debug and 1 or 0, 0 )
	GameSetPostFxParameter( "vroid_tint", 1, 1, 1, S.opacity )
	GameSetPostFxParameter( "vroid_bounds", bx0, by0, bx1, by1 )
	GameSetPostFxParameter( "vroid_l0_rect", r0[1], r0[2], r0[3], r0[4] )
	GameSetPostFxParameter( "vroid_l0_uv",   r0[5], r0[6], r0[7], r0[8] )
	GameSetPostFxParameter( "vroid_l1_rect", r1[1], r1[2], r1[3], r1[4] )
	GameSetPostFxParameter( "vroid_l1_uv",   r1[5], r1[6], r1[7], r1[8] )
	GameSetPostFxParameter( "vroid_l2_rect", r2[1], r2[2], r2[3], r2[4] )
	GameSetPostFxParameter( "vroid_l2_uv",   r2[5], r2[6], r2[7], r2[8] )
	GameSetPostFxParameter( "vroid_sway1", s1x, s1y, s1p, s1l )
	GameSetPostFxParameter( "vroid_sway2", s2x, s2y, s2p, s2l )
	state.was_visible = true
end

-- =====================================================================================================
-- callbacks
-- =====================================================================================================

function OnWorldInitialized()
	state.texture_bound = false
	if AVATAR then bind_texture() end
	if not SHADER_PATCHED then
		GamePrint( "VRoid Avatar: could not patch the screen shader, see logger.txt" )
		print( TAG .. "the wizard stays visible because the avatar cannot be drawn" )
	elseif not AVATAR then
		GamePrint( "VRoid Avatar: no avatar installed - run the VRoid Noita Converter" )
	end
end

function OnPlayerSpawned( player_entity )
	state.last_x = nil
	refresh_settings()
end

local error_count = 0
function OnWorldPostUpdate()
	local ok, err = pcall( update_avatar )
	if not ok then
		error_count = error_count + 1
		if error_count <= 5 then print( TAG .. "update error: " .. tostring( err ) ) end
	end
end
