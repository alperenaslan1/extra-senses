# Opens the main scene of a Godot project without changing it, presses keys and quits. Godot's --write-movie option records the video.
# Usage: godot_console --path <project> --script <this file> --write-movie <movie.avi> --fixed-fps 30 -- <step...>
# Steps: key:<key>[=<hold ms>]  down:<key>  up:<key>  wait:<ms>   Key names are Godot's own: Right, Space, A, Shift
extends SceneTree


func _initialize() -> void:
	change_scene_to_file(ProjectSettings.get_setting("application/run/main_scene"))
	_play(OS.get_cmdline_user_args())


func _play(steps: PackedStringArray) -> void:
	var clock := 0.5
	var failed := false
	await create_timer(clock).timeout
	for i in steps.size():
		var kind := steps[i].get_slice(":", 0)
		var arg := steps[i].get_slice(":", 1)
		var ms := 0
		var known := true
		match kind:
			"key":
				ms = int(arg.get_slice("=", 1)) if "=" in arg else 60
				known = _press(arg.get_slice("=", 0), true)
				await create_timer(ms / 1000.0).timeout
				_press(arg.get_slice("=", 0), false)
			"down", "up":
				known = _press(arg, kind == "down")
			"wait":
				ms = int(arg)
				await create_timer(ms / 1000.0).timeout
			_:
				known = false
		failed = failed or not known
		print("%d. %s: %s (movie %.1f-%.1f s)" % [i + 1, steps[i], "ok" if known else "FAILED (unknown step or key)", clock, clock + ms / 1000.0])
		clock += ms / 1000.0
	await create_timer(0.5).timeout
	quit(1 if failed else 0)


func _press(key_name: String, down: bool) -> bool:
	var code := OS.find_keycode_from_string(key_name)
	if code == KEY_NONE:
		return false
	var event := InputEventKey.new()
	event.keycode = code
	event.physical_keycode = code
	event.pressed = down
	Input.parse_input_event(event)
	return true
