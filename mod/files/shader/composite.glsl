
	// ---- VRoid Avatar mod: composite the avatar into the foreground layer (before lighting) ----
	vec4 vroid_c = vroid_sample( world_pos, world_viewport_size / window_size );
	float vroid_cover = 0.0;
	vec3 vroid_unlit = vec3( 0.0 );
	if( vroid_c.a > 0.001 )
	{
		vec4 vroid_fgp = vec4( color_fg.rgb * color_fg.a, color_fg.a );
		vec4 vroid_res;
		if( vroid_cfg.y > 0.5 )
		{
			vroid_res = vroid_c + vroid_fgp * ( 1.0 - vroid_c.a );     // avatar in front of everything
			vroid_cover = vroid_c.a;
		}
		else
		{
			vroid_res = vroid_fgp + vroid_c * ( 1.0 - vroid_fgp.a );   // terrain, liquids, wand, etc. in front
			vroid_cover = vroid_c.a * ( 1.0 - vroid_fgp.a );
		}
		color_fg = vec4( vroid_res.rgb / max( vroid_res.a, 0.0001 ), vroid_res.a );
		vroid_unlit = color_fg.rgb;
	}

