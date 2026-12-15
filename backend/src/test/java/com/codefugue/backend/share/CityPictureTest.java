package com.codefugue.backend.share;

import com.codefugue.backend.compose.AnalysisCache;
import com.codefugue.backend.compose.ComposeEvent;
import com.codefugue.backend.compose.FileNode;
import org.junit.jupiter.api.Test;

import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

class CityPictureTest {

    @Test
    void drawsEveryBuildingInsideThePicture() {
        AnalysisCache cache = new AnalysisCache();
        cache.put(CityPictureFixtures.sampleRepo(), 48);
        var snap = cache.snapshot("ACME/Rocket").orElseThrow();
        var faces = CityPicture.faces(snap, 300, 200, 100);
        // 40 buildings and 4 district plates, three faces each.
        assertEquals((40 + 4) * 3, faces.size());
        for (var f : faces) {
            for (double x : f.xs()) assertTrue(x >= -0.01 && x <= 300.01);
            for (double y : f.ys()) assertTrue(y >= -0.01 && y <= 200.01);
        }
    }

    @Test
    void previewCardAndBadgeShowTheCity() throws Exception {
        AnalysisCache cache = new AnalysisCache();
        cache.put(CityPictureFixtures.sampleRepo(), 48);
        var snap = cache.snapshot("acme/rocket").orElseThrow();
        byte[] png = OgImages.repoCard("acme/rocket", null, 0, CityPicture.faces(snap, 680, 500, 160));
        var img = ImageIO.read(new ByteArrayInputStream(png));
        assertEquals(OgImages.W, img.getWidth());
        String svg = Badge.city("acme/rocket", CityPicture.faces(snap, 175, 120, 60));
        assertTrue(svg.contains("Listen to acme/rocket on Sonyx"));
        assertTrue(svg.contains("<polygon"));
        // Kept for a visual check of the design (target/ is not committed).
        Files.write(Path.of("target", "city-card.png"), png);
        Files.writeString(Path.of("target", "city-badge.svg"), svg);
    }
}
