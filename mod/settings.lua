dofile( "data/scripts/lib/mod_settings.lua" )

local mod_id = "vroid_avatar"
mod_settings_version = 1
mod_settings =
{
	{
		id = "enabled",
		ui_name = "Show VRoid avatar",
		ui_description = "Turn off to get the vanilla wizard back.",
		value_default = true,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "avatar_height",
		ui_name = "Avatar height",
		ui_description = "Height of the avatar in world pixels. The vanilla wizard is about 16.\nThis only changes the look, not the hitbox.",
		value_default = 18,
		value_min = 10,
		value_max = 48,
		value_display_formatting = " $0 px",
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "y_offset",
		ui_name = "Vertical offset",
		ui_description = "Moves the avatar up (negative) or down (positive) in world pixels.",
		value_default = 0,
		value_min = -8,
		value_max = 8,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "self_illumination",
		ui_name = "Self illumination",
		ui_description = "How much the avatar ignores the game's darkness. 0 = lit exactly like the world.",
		value_default = 35,
		value_min = 0,
		value_max = 100,
		value_display_formatting = " $0%",
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "sway_strength",
		ui_name = "Hair / skirt physics",
		ui_description = "How strongly the physics layers (hair, skirt, ...) react to movement.",
		value_default = 100,
		value_min = 0,
		value_max = 200,
		value_display_formatting = " $0%",
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "anim_speed",
		ui_name = "Animation speed",
		ui_description = "Playback speed of the avatar animations.",
		value_default = 100,
		value_min = 50,
		value_max = 200,
		value_display_formatting = " $0%",
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "opacity",
		ui_name = "Opacity",
		ui_description = "Avatar opacity.",
		value_default = 100,
		value_min = 10,
		value_max = 100,
		value_display_formatting = " $0%",
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "world_in_front",
		ui_name = "Draw terrain in front of the avatar",
		ui_description = "Off (recommended): the avatar is drawn in front, like the wizard. Liquids still cover it.\nOn: everything in the world layer (terrain, cave walls, your wand) covers the avatar.",
		value_default = false,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "hide_cape",
		ui_name = "Hide the cape",
		ui_description = "Removes the wizard's cloth cape.",
		value_default = true,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "hide_arm",
		ui_name = "Hide the wizard's arm",
		ui_description = "Hides the little arm that holds the wand. The wand itself stays visible.",
		value_default = true,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "wand_arm",
		ui_name = "Avatar arm holds the wand",
		ui_description = "The avatar's back arm reaches for the held wand and turns with it.\nNeeds an avatar converted with 'Wand arm' ticked.",
		value_default = true,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		id = "move_wand",
		ui_name = "Move the wand to the avatar's hand",
		ui_description = "Moves the point the wand is held at (and shoots from) to the avatar's shoulder,\nso the wand sits in the avatar's hand. Turn off if wands look misplaced.",
		value_default = true,
		scope = MOD_SETTING_SCOPE_RUNTIME,
	},
	{
		category_id = "troubleshooting",
		ui_name = "Troubleshooting",
		foldable = true,
		_folded = true,
		settings = {
			{
				id = "invert_facing",
				ui_name = "Avatar faces the wrong way",
				ui_description = "Enable if the avatar looks away from where you aim.",
				value_default = false,
				scope = MOD_SETTING_SCOPE_RUNTIME,
			},
			{
				id = "swap_red_blue",
				ui_name = "Swap red and blue",
				ui_description = "Toggle if the avatar's colors look wrong (blue skin, etc).",
				value_default = true,
				scope = MOD_SETTING_SCOPE_RUNTIME,
			},
			{
				id = "debug_box",
				ui_name = "Show debug box",
				ui_description = "Draws a pink box where the avatar should be, with the whole avatar sprite sheet\nstretched inside it. No box = position problem. Box without a sprite sheet = the image does not load.",
				value_default = false,
				scope = MOD_SETTING_SCOPE_RUNTIME,
			},
			{
				id = "flip_vertical",
				ui_name = "Avatar is upside down",
				ui_description = "Toggle if the avatar frames appear upside down or garbled.",
				value_default = false,
				scope = MOD_SETTING_SCOPE_RUNTIME,
			},
		},
	},
}

function ModSettingsUpdate( init_scope )
	local old_version = mod_settings_get_version( mod_id )
	mod_settings_update( mod_id, mod_settings, init_scope )
end

function ModSettingsGuiCount()
	return mod_settings_gui_count( mod_id, mod_settings )
end

function ModSettingsGui( gui, in_main_menu )
	mod_settings_gui( mod_id, mod_settings, gui, in_main_menu )
end
