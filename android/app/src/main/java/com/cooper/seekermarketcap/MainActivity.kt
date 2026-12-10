package com.cooper.seekermarketcap

import android.content.Intent
import android.os.Bundle
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import com.solanamobile.seekerconnect.compose.SeekerConnectDialogs

/** A challenge code from a link, waiting for the signed-in game to open it. */
internal object DeepLinks {
    val challenge = kotlinx.coroutines.flow.MutableStateFlow<String?>(null)

    /** https://…/c/CODE (App Link) or capduel://c/CODE (the web page's "Open" button). */
    fun read(intent: Intent?) {
        val data = intent?.data ?: return
        val code = when {
            data.scheme == "capduel" && data.host == "c" -> data.pathSegments.firstOrNull()
            data.scheme == "https" && data.pathSegments.size == 2 && data.pathSegments[0] == "c" -> data.pathSegments[1]
            else -> null
        }?.uppercase()?.takeIf { it.matches(Regex("[A-HJ-NP-Z2-9]{6}")) } ?: return
        challenge.value = code
    }
}

class MainActivity : ComponentActivity() {
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        DeepLinks.read(intent)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) DeepLinks.read(intent)
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
            navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
        )
        val wallet = AndroidWalletAuth(this)
        setContent {
            CompositionLocalProvider(LocalWalletAuth provides wallet) {
                MaterialTheme(colorScheme = gameColors, typography = gameTypography) {
                    LocalGatewayAccess { MarketGameApp() }
                    SeekerConnectDialogs(wallet.dialogs)
                }
            }
        }
    }
}
