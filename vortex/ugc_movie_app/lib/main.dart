import 'dart:async';
import 'package:flutter/material';
import 'package:flutter/services.dart';
import 'package:video_player/video_player.dart';
import 'package:google_fonts/google_fonts.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setPreferredOrientations([
    DeviceOrientation.portraitUp,
    DeviceOrientation.landscapeLeft,
    DeviceOrientation.landscapeRight,
  ]);
  runApp(const VinstaApp());
}

class VinstaApp extends StatelessWidget {
  const VinstaApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Vinsta Neon Player',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark().copyWith(
        scaffoldBackgroundColor: const Color(0xFF0D0D12),
        primaryColor: const Color(0xFF00E5FF),
      ),
      home: const VinstaVideoPlayer(),
    );
  }
}

class VinstaVideoPlayer extends StatefulWidget {
  const VinstaVideoPlayer({super.key});

  @override
  State<VinstaVideoPlayer> createState() => _VinstaVideoPlayerState();
}

class _VinstaVideoPlayerState extends State<VinstaVideoPlayer> {
  late VideoPlayerController _controller;
  bool _isInitialized = false;
  bool _showControls = true;
  Timer? _hideTimer;

  // Player Settings & Features
  double _playbackSpeed = 1.0;
  double _volume = 1.0;
  bool _isMuted = false;
  bool _isNeonGlow = true;
  final Color _neonCyan = const Color(0xFF00E5FF);
  final Color _neonPurple = const Color(0xFFD500F9);
  
  double? _aspectRatio;

  @override
  void initState() {
    super.initState();
    _initializePlayer();
  }

  void _initializePlayer() async {
    _controller = VideoPlayerController.asset('assets/video.mp4')
      ..addListener(() => setState(() {}))
      ..setLooping(true);

    try {
      await _controller.initialize();
      setState(() {
        _isInitialized = true;
        _aspectRatio = _controller.value.aspectRatio;
      });
      _controller.play();
      _startHideTimer();
    } catch (e) {
      debugPrint("Video error: $e");
    }
  }

  void _toggleControls() {
    setState(() => _showControls = !_showControls);
    if (_showControls) _startHideTimer();
  }

  void _startHideTimer() {
    _hideTimer?.cancel();
    _hideTimer = Timer(const Duration(seconds: 4), () {
      if (mounted && _controller.value.isPlaying) {
        setState(() => _showControls = false);
      }
    });
  }

  void _seekRelative(int seconds) {
    final currentPos = _controller.value.position;
    final newPos = currentPos + Duration(seconds: seconds);
    _controller.seekTo(newPos);
    _startHideTimer();
  }

  void _changeSpeed(double speed) {
    setState(() => _playbackSpeed = speed);
    _controller.setPlaybackSpeed(speed);
  }

  void _toggleMute() {
    setState(() {
      _isMuted = !_isMuted;
      _controller.setVolume(_isMuted ? 0 : _volume);
    });
  }

  @override
  void dispose() {
    _hideTimer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: GestureDetector(
        onTap: _toggleControls,
        child: Stack(
          alignment: Alignment.center,
          children: [
            // Video Player with Ambient Glow Frame
            Center(
              child: _isInitialized
                  ? Container(
                      decoration: _isNeonGlow
                          ? BoxDecoration(
                              boxShadow: [
                                BoxShadow(
                                  color: _neonCyan.withOpacity(0.4),
                                  blurRadius: 30,
                                  spreadRadius: 3,
                                ),
                              ],
                            )
                          : null,
                      child: AspectRatio(
                        aspectRatio: _aspectRatio ?? _controller.value.aspectRatio,
                        child: VideoPlayer(_controller),
                      ),
                    )
                  : CircularProgressIndicator(color: _neonCyan),
            ),

            // Neon Overlay Controls
            if (_showControls && _isInitialized) _buildOverlayControls(),
          ],
        ),
      ),
    );
  }

  Widget _buildOverlayControls() {
    final position = _controller.value.position;
    final duration = _controller.value.duration;

    return Container(
      color: Colors.black54,
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          // Header Bar
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'VINSTA PLAYER',
                style: GoogleFonts.orbitron(
                  color: _neonCyan,
                  fontWeight: FontWeight.bold,
                  fontSize: 18,
                  shadows: [Shadow(color: _neonCyan, blurRadius: 12)],
                ),
              ),
              Row(
                children: [
                  IconButton(
                    icon: Icon(_isNeonGlow ? Icons.lightbulb : Icons.lightbulb_outline, color: _neonPurple),
                    onPressed: () => setState(() => _isNeonGlow = !_isNeonGlow),
                    tooltip: 'Neon Glow Switch',
                  ),
                  PopupMenuButton<double>(
                    icon: Icon(Icons.speed, color: _neonCyan),
                    onSelected: _changeSpeed,
                    itemBuilder: (context) => [0.5, 1.0, 1.25, 1.5, 2.0]
                        .map((s) => PopupMenuItem(value: s, child: Text('${s}x Speed')))
                        .toList(),
                  ),
                ],
              )
            ],
          ),

          // Central Quick Controls
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              IconButton(
                iconSize: 48,
                icon: Icon(Icons.replay_10, color: _neonCyan),
                onPressed: () => _seekRelative(-10),
              ),
              const SizedBox(width: 24),
              IconButton(
                iconSize: 68,
                icon: Icon(
                  _controller.value.isPlaying ? Icons.pause_circle_filled : Icons.play_circle_fill,
                  color: _neonPurple,
                ),
                onPressed: () {
                  setState(() {
                    _controller.value.isPlaying ? _controller.pause() : _controller.play();
                  });
                },
              ),
              const SizedBox(width: 24),
              IconButton(
                iconSize: 48,
                icon: Icon(Icons.forward_10, color: _neonCyan),
                onPressed: () => _seekRelative(10),
              ),
            ],
          ),

          // Bottom Progress & Seek Slider
          Column(
            children: [
              SliderTheme(
                data: SliderThemeData(
                  activeTrackColor: _neonCyan,
                  thumbColor: _neonPurple,
                  overlayColor: _neonPurple.withOpacity(0.2),
                  trackHeight: 4,
                ),
                child: Slider(
                  value: position.inMilliseconds.clamp(0, duration.inMilliseconds).toDouble(),
                  max: duration.inMilliseconds.toDouble(),
                  onChanged: (val) {
                    _controller.seekTo(Duration(milliseconds: val.toInt()));
                  },
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      '${_formatDuration(position)} / ${_formatDuration(duration)}',
                      style: TextStyle(color: _neonCyan, fontSize: 13),
                    ),
                    Row(
                      children: [
                        IconButton(
                          icon: Icon(_isMuted ? Icons.volume_off : Icons.volume_up, color: _neonCyan),
                          onPressed: _toggleMute,
                        ),
                        IconButton(
                          icon: Icon(Icons.aspect_ratio, color: _neonCyan),
                          onPressed: () {
                            setState(() {
                              if (_aspectRatio == 16 / 9) {
                                _aspectRatio = 4 / 3;
                              } else if (_aspectRatio == 4 / 3) {
                                _aspectRatio = 1.0;
                              } else {
                                _aspectRatio = 16 / 9;
                              }
                            });
                          },
                        ),
                      ],
                    )
                  ],
                ),
              )
            ],
          )
        ],
      ),
    );
  }

  String _formatDuration(Duration duration) {
    String twoDigits(int n) => n.toString().padLeft(2, '0');
    final minutes = twoDigits(duration.inMinutes.remainder(60));
    final seconds = twoDigits(duration.inSeconds.remainder(60));
    return '$minutes:$seconds';
  }
}