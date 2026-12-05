package com.cooper.seekermarketcap

import android.os.Bundle
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.CompositionLocalProvider
import com.solanamobile.seekerconnect.compose.SeekerConnectDialogs

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
