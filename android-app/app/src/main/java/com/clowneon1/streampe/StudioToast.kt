package com.clowneon1.streampe

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.animation.AccelerateInterpolator
import android.view.animation.DecelerateInterpolator
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import java.lang.ref.WeakReference

object StudioToast {

    private val handler = Handler(Looper.getMainLooper())
    private var currentToastRef: WeakReference<View>? = null
    private var dismissRunnable: Runnable? = null
    private var activeLayoutListener: View.OnLayoutChangeListener? = null
    private var observedNavRef: WeakReference<View>? = null

    fun show(
        activity: Activity?,
        message: String,
        isSuccess: Boolean = false,
        isError: Boolean = false
    ) {
        val root = activity?.findViewById<ViewGroup>(R.id.toastOverlay)
            ?: activity?.findViewById<ViewGroup>(android.R.id.content)
        showOnView(root, message, isSuccess, isError, explicitActivity = activity)
    }

    fun show(
        anchorView: View?,
        message: String,
        isSuccess: Boolean = false,
        isError: Boolean = false
    ) {
        showOnView(anchorView, message, isSuccess, isError, explicitActivity = null)
    }

    private fun showOnView(
        anchorView: View?,
        message: String,
        isSuccess: Boolean,
        isError: Boolean,
        explicitActivity: Activity? = null
    ) {
        val view = anchorView ?: return
        val activity = explicitActivity ?: findActivity(view.context)

        // Find the most appropriate container: dedicated overlay first, then window content, then rootView
        val targetContainer: ViewGroup? = activity?.findViewById(R.id.toastOverlay)
            ?: activity?.findViewById(android.R.id.content)
            ?: (view.rootView as? ViewGroup)

        if (targetContainer == null) {
            Toast.makeText(view.context, message, Toast.LENGTH_SHORT).show()
            return
        }

        handler.post {
            try {
                // 1. Cleanly cancel pending dismiss and running animators on any existing toast
                dismissRunnable?.let { handler.removeCallbacks(it) }
                dismissRunnable = null

                activeLayoutListener?.let { listener ->
                    observedNavRef?.get()?.removeOnLayoutChangeListener(listener)
                }
                activeLayoutListener = null
                observedNavRef = null

                currentToastRef?.get()?.let { oldView ->
                    oldView.animate().cancel()
                    try { (oldView.parent as? ViewGroup)?.removeView(oldView) } catch (_: Exception) {}
                }
                currentToastRef = null

                val context = targetContainer.context
                val inflater = LayoutInflater.from(context)
                val toastView = inflater.inflate(R.layout.layout_studio_toast, targetContainer, false)

                val badgeLayout = toastView.findViewById<FrameLayout>(R.id.layoutToastBadge)
                val ivIcon = toastView.findViewById<ImageView>(R.id.ivToastIcon)
                val tvMessage = toastView.findViewById<TextView>(R.id.tvToastMessage)

                // Clean message
                val cleanMessage = message
                    .removePrefix("⚠")
                    .removeSuffix("✓")
                    .trim()
                tvMessage.text = cleanMessage

                // Status styling
                val isSuccessState = isSuccess ||
                        message.contains("✓") ||
                        message.contains("Connected", ignoreCase = true) ||
                        message.contains("Paired", ignoreCase = true)

                val isErrorState = isError || message.contains("⚠") ||
                        message.contains("failed", ignoreCase = true) ||
                        message.contains("Unable", ignoreCase = true) ||
                        message.contains("Disconnected", ignoreCase = true)

                when {
                    isSuccessState -> {
                        badgeLayout.setBackgroundResource(R.drawable.bg_toast_badge_success)
                        ivIcon.setImageResource(R.drawable.ic_toast_success)
                    }
                    isErrorState -> {
                        badgeLayout.setBackgroundResource(R.drawable.bg_toast_badge_error)
                        ivIcon.setImageResource(R.drawable.ic_toast_error)
                    }
                    else -> {
                        badgeLayout.setBackgroundResource(R.drawable.bg_toast_badge_info)
                        ivIcon.setImageResource(R.drawable.ic_toast_info)
                    }
                }

                // Dynamic bottom clearance calculation
                val bottomNav = activity?.findViewById<View>(R.id.layoutBottomNav)

                fun computeClearance(): Int {
                    val isNavVisible = bottomNav != null && bottomNav.visibility == View.VISIBLE
                    val navHeight = if (isNavVisible) {
                        if (bottomNav.height > 0) bottomNav.height else dpToPx(context, 52)
                    } else 0
                    return dpToPx(context, 20) + navHeight
                }

                val params = FrameLayout.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                ).apply {
                    gravity = Gravity.CENTER_HORIZONTAL or Gravity.BOTTOM
                    bottomMargin = computeClearance()
                }

                toastView.alpha = 0f
                toastView.scaleX = 0.90f
                toastView.scaleY = 0.90f
                toastView.translationY = dpToPx(context, 16).toFloat()
                toastView.elevation = dpToPx(context, 32).toFloat()

                targetContainer.addView(toastView, params)
                currentToastRef = WeakReference(toastView)

                // Watch bottomNav layout changes: if screen changes or nav appears/hides mid-toast,
                // smoothly adjust the toast position so it never breaks style or gets obscured
                if (bottomNav != null) {
                    val navListener = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
                        val newMargin = computeClearance()
                        val lp = toastView.layoutParams as? FrameLayout.LayoutParams
                        if (lp != null && lp.bottomMargin != newMargin) {
                            lp.bottomMargin = newMargin
                            toastView.layoutParams = lp
                        }
                    }
                    bottomNav.addOnLayoutChangeListener(navListener)
                    activeLayoutListener = navListener
                    observedNavRef = WeakReference(bottomNav)
                }

                // Snappy entrance
                toastView.animate()
                    .alpha(1f)
                    .scaleX(1f)
                    .scaleY(1f)
                    .translationY(0f)
                    .setDuration(200)
                    .setInterpolator(DecelerateInterpolator())
                    .start()

                fun dismissToast() {
                    dismissRunnable?.let { handler.removeCallbacks(it) }
                    dismissRunnable = null

                    activeLayoutListener?.let { listener ->
                        observedNavRef?.get()?.removeOnLayoutChangeListener(listener)
                    }
                    activeLayoutListener = null
                    observedNavRef = null

                    toastView.animate().cancel()
                    toastView.animate()
                        .alpha(0f)
                        .scaleX(0.90f)
                        .scaleY(0.90f)
                        .translationY(dpToPx(context, 12).toFloat())
                        .setDuration(160)
                        .setInterpolator(AccelerateInterpolator())
                        .withEndAction {
                            try { (toastView.parent as? ViewGroup)?.removeView(toastView) } catch (_: Exception) {}
                            if (currentToastRef?.get() === toastView) {
                                currentToastRef = null
                            }
                        }
                        .start()
                }

                toastView.setOnClickListener { dismissToast() }

                val autoDismiss = Runnable { dismissToast() }
                dismissRunnable = autoDismiss
                handler.postDelayed(autoDismiss, 2400L)
            } catch (_: Exception) {
                Toast.makeText(view.context, message, Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun findActivity(context: Context?): Activity? {
        var ctx = context
        while (ctx is ContextWrapper) {
            if (ctx is Activity) return ctx
            ctx = ctx.baseContext
        }
        return null
    }

    private fun dpToPx(context: Context, dp: Int): Int {
        return (dp * context.resources.displayMetrics.density).toInt()
    }
}
