import 'package:flutter/material.dart';
import 'package:video_player/video_player.dart';

class ReelVideoPlayer extends StatelessWidget {
  const ReelVideoPlayer({
    required this.controller,
    required this.thumbnailUrl,
    required this.onTap,
    super.key,
  });

  final VideoPlayerController? controller;
  final String thumbnailUrl;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final activeController = controller;
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTap: onTap,
      child: Stack(
        fit: StackFit.expand,
        children: [
          _buildBackdrop(),
          if (activeController != null && activeController.value.isInitialized)
            FittedBox(
              fit: BoxFit.cover,
              clipBehavior: Clip.hardEdge,
              child: SizedBox(
                width: activeController.value.size.width,
                height: activeController.value.size.height,
                child: VideoPlayer(activeController),
              ),
            ),
          if (activeController != null && activeController.value.isInitialized)
            _PlaybackIndicator(controller: activeController),
        ],
      ),
    );
  }

  Widget _buildBackdrop() {
    if (thumbnailUrl.isNotEmpty) {
      return Image.network(
        thumbnailUrl,
        fit: BoxFit.cover,
        errorBuilder: (context, error, stackTrace) => _placeholder(),
      );
    }
    return _placeholder();
  }

  Widget _placeholder() => const DecoratedBox(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF29213D), Color(0xFF11111A), Color(0xFF09090D)],
          ),
        ),
        child: Center(
          child: Icon(Icons.movie_outlined, size: 64, color: Colors.white24),
        ),
      );
}

class _PlaybackIndicator extends StatefulWidget {
  const _PlaybackIndicator({required this.controller});

  final VideoPlayerController controller;

  @override
  State<_PlaybackIndicator> createState() => _PlaybackIndicatorState();
}

class _PlaybackIndicatorState extends State<_PlaybackIndicator> {
  bool? _isPlaying;

  @override
  void initState() {
    super.initState();
    _isPlaying = widget.controller.value.isPlaying;
    widget.controller.addListener(_handleControllerUpdate);
  }

  @override
  void didUpdateWidget(covariant _PlaybackIndicator oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller.removeListener(_handleControllerUpdate);
      _isPlaying = widget.controller.value.isPlaying;
      widget.controller.addListener(_handleControllerUpdate);
    }
  }

  void _handleControllerUpdate() {
    final isPlaying = widget.controller.value.isPlaying;
    if (isPlaying != _isPlaying && mounted) {
      setState(() => _isPlaying = isPlaying);
    }
  }

  @override
  void dispose() {
    widget.controller.removeListener(_handleControllerUpdate);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_isPlaying ?? false) return const SizedBox.shrink();
    return const Center(
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: Colors.black45,
          shape: BoxShape.circle,
        ),
        child: Padding(
          padding: EdgeInsets.all(14),
          child: Icon(Icons.play_arrow_rounded, size: 42, color: Colors.white),
        ),
      ),
    );
  }
}
