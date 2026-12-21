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
	S.wand_arm      = setting( "wand_arm", true )
	S.move_wand     = setting( "move_wand", true )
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
	phys = { { x = 0, y = 0, vx = 0, vy = 0 }, { x = 0, y = 0, vx = 0, vy = 0 } },
	last_facing = 1,
	arm_angle = nil,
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

-- a bouncier spring for the physics shapes (lets hair overshoot and settle like the cape)
local function step_phys( s, tx, ty, dt, k, d )
	s.vx = s.vx + ( ( tx - s.x ) * k - s.vx * d ) * dt
	s.vy = s.vy + ( ( ty - s.y ) * k - s.vy * d ) * dt
	s.x = clamp( s.x + s.vx * dt, -1.3, 1.3 )
	s.y = clamp( s.y + s.vy * dt, -1.3, 1.3 )
end

-- world position of the item in the player's hands, or nil
local function get_held_item_pos( player )
	local inv = EntityGetFirstComponentIncludingDisabled( player, "Inventory2Component" )
	if not inv then return nil end
	local item = ComponentGetValue2( inv, "mActiveItem" )
	if not item or item == 0 or not EntityGetIsAlive( item ) then return nil end
	local ix, iy = EntityGetTransform( item )
	return ix, iy
end

-- Move the game's own arm anchor (where the wand and its projectiles come from) onto the avatar's shoulder.
-- Feedback loop on the HotspotComponent offset; if it turns out the offset does nothing, give up and restore it.
local arm_root = { comp = nil, ox = 0, oy = 0, cur_x = 0, cur_y = 0, frames = 0, err0 = nil, failed = false }

local function find_arm_entity( player )
	for _, child in ipairs( EntityGetAllChildren( player ) or {} ) do
		if EntityGetName( child ) == "arm_r" or EntityHasTag( child, "player_arm_r" ) then return child end
	end
	return nil
end

local function restore_arm_root()
	if not arm_root.comp then
		local player = get_player()
		arm_root.comp = player and EntityGetFirstComponentIncludingDisabled( player, "HotspotComponent", "right_arm_root" ) or nil
	end
	if arm_root.comp then
		pcall( ComponentSetValue2, arm_root.comp, "offset", arm_root.ox, arm_root.oy )
		arm_root.cur_x, arm_root.cur_y = arm_root.ox, arm_root.oy
	end
end

local function move_arm_root( player, want_x, want_y, sx )
	if arm_root.failed then return end
	local comp = EntityGetFirstComponentIncludingDisabled( player, "HotspotComponent", "right_arm_root" )
	local arm_e = find_arm_entity( player )
	if not comp or not arm_e then return end
	if comp ~= arm_root.comp then
		-- the vanilla player has no offset on this hotspot; using 0,0 (not the saved value) also repairs
		-- saves made by an older version of this mod
		local ox, oy = ComponentGetValue2( comp, "offset" )
		arm_root = { comp = comp, ox = 0, oy = 0, cur_x = ox or 0, cur_y = oy or 0, frames = 0, err0 = nil, failed = false }
	end
	local rx, ry = EntityGetTransform( arm_e )
	local ex, ey = want_x - rx, want_y - ry
	local err = math.sqrt( ex * ex + ey * ey )
	arm_root.frames = arm_root.frames + 1
	if arm_root.frames == 3 then arm_root.err0 = err end
	if arm_root.frames == 40 and arm_root.err0 and arm_root.err0 > 1.5 and err > arm_root.err0 * 0.6 then
		print( TAG .. "the wand anchor could not be moved (" .. string.format( "%.1f", err ) .. " px off), using arm reach instead" )
		restore_arm_root()
		arm_root.failed = true
		return
	end
	local fx = ( sx and sx < 0 ) and -1 or 1
	arm_root.cur_x = clamp( arm_root.cur_x + ex * fx * 0.5, arm_root.ox - 12, arm_root.ox + 12 )
	arm_root.cur_y = clamp( arm_root.cur_y + ey * 0.5, arm_root.oy - 12, arm_root.oy + 12 )
	ComponentSetValue2( comp, "offset", arm_root.cur_x, arm_root.cur_y )
end

local function angle_lerp( a, b, t )
	local d = ( b - a + math.pi ) % ( 2 * math.pi ) - math.pi
	return a + d * t
end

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
			restore_arm_root()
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

	-- ---- physics ----
	-- movement that was not already part of the baked animation pushes hair / skirt around
	local baked_vx = ( anim.vx or 0 ) * S.height * facing
	local baked_vy = ( anim.vy or 0 ) * S.height
	local rel_vx = state.vx - baked_vx
	local rel_vy = state.vy - baked_vy
	local ref = S.height * 3.0 -- "fast" speed in world units per second (about 3 body heights)

	-- force direction in world space (x right, y down): opposite to the movement
	local fx = clamp( -rel_vx / ref, -1, 1 )
	local fy = clamp( -rel_vy / ( ref * 1.4 ), -1, 1 )
	-- turning around throws the hair the other way
	if facing ~= state.last_facing then
		for i = 1, 2 do state.phys[i].vx = state.phys[i].vx - facing * 6 end
		state.last_facing = facing
	end
	step_phys( state.phys[1], fx, fy, dt, 60, 5.5 )
	step_phys( state.phys[2], fx * 0.8, fy * 0.8, dt, 75, 6.5 )

	-- shape variant weights: h < 0 blown backward, h > 0 forward; v < 0 lifted, v > 0 hanging down
	local frame_variant_scale = AVATAR.variant_scale or 0.7
	local function variant_rects( p, hbase, vbase )
		local h = p.x * facing * S.sway
		local v = p.y * S.sway
		-- small forces keep the neutral shape (avoids faint ghost copies), then ease in
		local function curve( x ) x = clamp( ( math.abs( x ) - 0.12 ) / 0.75, 0, 1 ) return x * x * ( 3 - 2 * x ) end
		local wh = curve( h )
		local wv = curve( v )
		local hb = hbase + ( h < 0 and 0 or 6 )   -- back / front
		local vb = vbase + ( v < 0 and 12 or 18 ) -- up / down
		local rh = { layer_rect( fr, hb, ax, ay, scale / frame_variant_scale, facing, aw, ah ) }
		local rv = { layer_rect( fr, vb, ax, ay, scale / frame_variant_scale, facing, aw, ah ) }
		if rh[3] <= rh[1] then wh = 0 end
		if rv[3] <= rv[1] then wv = 0 end
		local sum = wh + wv
		if sum > 0.9 then wh, wv = wh * 0.9 / sum, wv * 0.9 / sum end
		return rh, rv, wh, wv
	end
	local r1h, r1v, w1h, w1v = variant_rects( state.phys[1], 23, 23 )
	local r2h, r2v, w2h, w2v = variant_rects( state.phys[2], 47, 47 )
	local has_variants = fr[25] ~= nil and ( fr[25] > 0 or fr[49] > 0 )

	-- extra shear on top (smaller when the baked shapes are there)
	local shear = has_variants and 0.35 or 1.0
	local max_sway = S.height * 0.22 * S.sway
	local tx = clamp( -rel_vx * 0.045 * S.sway * S.height / 18, -max_sway, max_sway ) * shear
	local ty = clamp( -rel_vy * 0.025 * S.sway * S.height / 18, -max_sway, max_sway * 0.5 ) * shear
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

	-- ---- back arm holding the wand ----
	local arm = AVATAR.arm
	local arm_rect, arm_uv, arm_xf, arm_misc = { 0, 0, 0, 0 }, { 0, 0, 0, 0 }, { 0, 0, 1, 0 }, { 1, 1, 0, 0 }
	local arm_box = nil
	if not ( arm and S.wand_arm and S.move_wand ) and arm_root.comp and arm_root.cur_x ~= arm_root.ox then restore_arm_root() end
	if arm and fr[21] ~= nil and arm.w > 0 and S.wand_arm then
		local shx = ax + fr[21] * scale * facing
		local shy = ay + fr[22] * scale
		if S.move_wand then
			local _, _, _, psx = EntityGetTransform( player )
			move_arm_root( player, shx, shy, psx )
		end
		-- where the hand should be (world space, y down)
		local ix, iy = get_held_item_pos( player )
		local tdx, tdy
		local reach = math.sqrt( arm.hand_x * arm.hand_x + arm.hand_y * arm.hand_y ) * scale
		if ix then
			tdx, tdy = ix - shx, iy - shy
		else
			-- empty hands: let the arm hang down, slightly forward
			tdx, tdy = facing * reach * 0.25, reach
		end
		local dist = math.sqrt( tdx * tdx + tdy * tdy )
		if dist < 0.01 then tdx, tdy, dist = facing * reach, 0, reach end
		-- mirror into "facing right" space, where the arm image was baked
		local mdx = tdx * facing
		local target = math.atan2( tdy, mdx ) - math.atan2( arm.hand_y, arm.hand_x )
		if state.arm_angle == nil or not ix then
			state.arm_angle = state.arm_angle and angle_lerp( state.arm_angle, target, 0.25 ) or target
		else
			state.arm_angle = angle_lerp( state.arm_angle, target, 0.6 )
		end
		local stretch = clamp( dist / math.max( reach, 0.01 ), 0.75, 1.3 )
		if not ix then stretch = 1 end
		local c, sn = math.cos( state.arm_angle ), math.sin( state.arm_angle )
		arm_rect = { arm.ox, arm.oy, arm.w, arm.h }
		arm_uv = { arm.x / aw, arm.y / ah, ( arm.x + arm.w ) / aw, ( arm.y + arm.h ) / ah }
		arm_xf = { shx, shy, c, sn }
		arm_misc = { facing, 1 / ( scale * stretch ), 0, 0 }
		-- bounding circle of the rotated arm
		local far = 0
		for _, p in ipairs( { { arm.ox, arm.oy }, { arm.ox + arm.w, arm.oy }, { arm.ox, arm.oy + arm.h }, { arm.ox + arm.w, arm.oy + arm.h } } ) do
			far = math.max( far, math.sqrt( p[1] * p[1] + p[2] * p[2] ) )
		end
		far = far * scale * stretch
		arm_box = { shx - far, shy - far, shx + far, shy + far }
	end

	-- bounds of all layers, padded by the sway amount
	local bx0, by0, bx1, by1 = math.huge, math.huge, -math.huge, -math.huge
	for _, r in ipairs( { r0, r1, r2, r1h, r1v, r2h, r2v } ) do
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
	if arm_box then
		bx0 = math.min( bx0, arm_box[1] ); by0 = math.min( by0, arm_box[2] )
		bx1 = math.max( bx1, arm_box[3] ); by1 = math.max( by1, arm_box[4] )
	end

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
	GameSetPostFxParameter( "vroid_l1h_rect", r1h[1], r1h[2], r1h[3], r1h[4] )
	GameSetPostFxParameter( "vroid_l1h_uv",   r1h[5], r1h[6], r1h[7], r1h[8] )
	GameSetPostFxParameter( "vroid_l1v_rect", r1v[1], r1v[2], r1v[3], r1v[4] )
	GameSetPostFxParameter( "vroid_l1v_uv",   r1v[5], r1v[6], r1v[7], r1v[8] )
	GameSetPostFxParameter( "vroid_l2h_rect", r2h[1], r2h[2], r2h[3], r2h[4] )
	GameSetPostFxParameter( "vroid_l2h_uv",   r2h[5], r2h[6], r2h[7], r2h[8] )
	GameSetPostFxParameter( "vroid_l2v_rect", r2v[1], r2v[2], r2v[3], r2v[4] )
	GameSetPostFxParameter( "vroid_l2v_uv",   r2v[5], r2v[6], r2v[7], r2v[8] )
	GameSetPostFxParameter( "vroid_pw", w1h, w1v, w2h, w2v )
	GameSetPostFxParameter( "vroid_arm_rect", arm_rect[1], arm_rect[2], arm_rect[3], arm_rect[4] )
	GameSetPostFxParameter( "vroid_arm_uv",   arm_uv[1], arm_uv[2], arm_uv[3], arm_uv[4] )
	GameSetPostFxParameter( "vroid_arm_xf",   arm_xf[1], arm_xf[2], arm_xf[3], arm_xf[4] )
	GameSetPostFxParameter( "vroid_arm_misc", arm_misc[1], arm_misc[2], arm_misc[3], arm_misc[4] )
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
	else
		print( TAG .. "avatar: " .. tostring( AVATAR.name ) .. ", built " .. tostring( AVATAR.built or "?" ) )
	end
end

-- Everything the mod changes on the player (invisible sprite and arm, removed cape, moved wand anchor) is
-- stored in the save. Noita saves when you quit from the pause menu, so whenever the real pause menu opens
-- the vanilla wizard is put back: a save made there is a normal vanilla save, and turning the mod off later
-- gives you the normal wizard. The avatar comes back as soon as the game continues.
local function restore_vanilla_player()
	local player = get_player()
	if not player then return end
	restore_arm_root()
	set_sprite_alpha( player, 1 )
	set_arm_alpha( player, 1 )
	if cape_removed_by_us[ player ] and find_cape( player ) == nil then
		local x, y = EntityGetTransform( player )
		local new_cape = EntityLoad( "data/entities/verlet_chains/cape/cape.xml", x, y )
		if new_cape and new_cape ~= 0 then
			EntitySetName( new_cape, "cape" )
			EntityAddChild( player, new_cape )
		end
	end
	cape_removed_by_us[ player ] = nil
	disable_avatar()
end

function OnPausedChanged( is_paused, is_inventory_pause )
	if is_inventory_pause then return end
	if is_paused then
		local ok, err = pcall( restore_vanilla_player )
		if not ok then print( TAG .. "could not restore the wizard: " .. tostring( err ) ) end
	else
		settings_frame = -1000 -- settings may have been changed in the pause menu
	end
end

function OnPlayerSpawned( player_entity )
	state.last_x = nil
	-- the vanilla wizard always has a cape: if it is missing, an earlier session of this mod removed it
	if find_cape( player_entity ) == nil then cape_removed_by_us[ player_entity ] = true end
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
