
	// ---- VRoid Avatar mod: partial self-illumination so the avatar stays readable in dark areas ----
	if( vroid_cover > 0.0 )
		color_fg.rgb = mix( color_fg.rgb, vroid_unlit, clamp( vroid_cover * vroid_cfg.z, 0.0, 1.0 ) );

