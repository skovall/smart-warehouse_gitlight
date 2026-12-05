package com.smartwarehouse.app;

import com.journeyapps.barcodescanner.CaptureActivity;
import com.journeyapps.barcodescanner.DecoratedBarcodeView;

// Для QR ячейки используем отдельный компактный экран камеры.
public class CellCaptureActivity extends CaptureActivity {
    @Override
    protected DecoratedBarcodeView initializeContent() {
        setContentView(R.layout.cell_scanner);
        return findViewById(R.id.zxing_barcode_scanner);
    }
}
