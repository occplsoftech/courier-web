package com.occpl.courier;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Printing and saving files for the web app (see CourierNativePlugin).
        registerPlugin(CourierNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
