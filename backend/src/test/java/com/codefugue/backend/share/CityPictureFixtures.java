package com.codefugue.backend.share;

import com.codefugue.backend.compose.ComposeEvent;
import com.codefugue.backend.compose.FileNode;

import java.util.ArrayList;
import java.util.List;

public final class CityPictureFixtures {
    private CityPictureFixtures() {
    }

    /** A made-up repo: three folders of files with different sizes and complexity. */
    public static List<ComposeEvent> sampleRepo() {
        List<FileNode> nodes = new ArrayList<>();
        String[] dirs = {"src/app", "src/lib", "server", ""};
        for (int i = 0; i < 40; i++) {
            String dir = dirs[i % dirs.length];
            String path = (dir.isEmpty() ? "" : dir + "/") + "file" + i + ".ts";
            nodes.add(new FileNode(path, path, dir, dir.split("/").length, 40 + (i * 37) % 600, 1 + (i * 13) % 90, 0, 2, "source", true));
        }
        List<ComposeEvent> events = new ArrayList<>();
        events.add(new ComposeEvent.RepoTree("acme/rocket", "main", 80, 1200, 40, 40, false, nodes));
        for (FileNode n : nodes) events.add(new ComposeEvent.NodeMetrics(n));
        events.add(new ComposeEvent.EdgeFound(nodes.get(0).id(), nodes.get(1).id()));
        events.add(new ComposeEvent.CompositionReady(nodes.size()));
        return events;
    }

}
