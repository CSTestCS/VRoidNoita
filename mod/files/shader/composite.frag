
	// ---- VRoid Avatar mod: composite the avatar into the foreground layer (before lighting) ----
	// tex_coord_ spans the screen (0..1, origin bottom left); the camera bounds map it to world units (y down)
	vec2 vroid_wp = vroid_cam.xy + vec2( tex_coord_.x, 1.0 - tex_coord_.y ) * vroid_cam.zw;
	vec4 vroid_c = vroid_cam.z > 0.0 ? vroid_sample( vroid_wp, vroid_cam.zw / window_size ) : vec4( 0.0 );
	float vroid_cover = 0.0;
	vec3 vroid_unlit = vec3( 0.0 );
	if( vroid_c.a > 0.001 )
	{
		vec4 vroid_fgp = vec4( color_fg.rgb * color_fg.a, color_fg.a );
		vec4 vroid_res;
		if( vroid_cfg.y > 0.5 )
		{
			vroid_res = vroid_c + vroid_fgp * ( 1.0 - vroid_c.a );     // avatar in front of the world...
			vroid_cover = vroid_c.a;
			if( liquid_mask > 0.5 )                                    // ...except liquids, which partly cover it
			{
				float vroid_liq = 0.6 * vroid_fgp.a;
				vroid_res = mix( vroid_res, vroid_fgp, vroid_liq );
				vroid_cover *= 1.0 - vroid_liq;
			}
		}
		else
		{
			vroid_res = vroid_fgp + vroid_c * ( 1.0 - vroid_fgp.a );   // terrain, liquids, wand, etc. in front
			vroid_cover = vroid_c.a * ( 1.0 - vroid_fgp.a );
		}
		color_fg = vec4( vroid_res.rgb / max( vroid_res.a, 0.0001 ), vroid_res.a );
		vroid_unlit = color_fg.rgb;
	}

