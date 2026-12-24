package com.uniqueoss.keel;

import com.intellij.ide.trustedProjects.TrustedProjects;
import com.intellij.openapi.actionSystem.*;
import com.intellij.openapi.progress.ProgressIndicator;
import com.intellij.openapi.progress.Task;
import com.intellij.openapi.project.DumbAwareAction;
import com.intellij.openapi.project.Project;
import com.intellij.openapi.ui.Messages;
import org.jetbrains.annotations.NotNull;
import java.nio.file.InvalidPathException;
import java.nio.file.Path;

public final class InspectAction extends DumbAwareAction {
    @Override public @NotNull ActionUpdateThread getActionUpdateThread() { return ActionUpdateThread.BGT; }

    @Override public void update(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        event.getPresentation().setEnabled(project != null && !project.isDisposed() &&
            project.getBasePath() != null && TrustedProjects.isProjectTrusted(project));
    }

    @Override public void actionPerformed(@NotNull AnActionEvent event) {
        Project project = event.getProject();
        if (project == null || project.isDisposed() || !TrustedProjects.isProjectTrusted(project)) return;
        String root = project.getBasePath();
        if (root == null) return;
        new Task.Backgroundable(project, "Inspecting Keel local metadata", true) {
            private String report;
            @Override public void run(@NotNull ProgressIndicator indicator) {
                if (project.isDisposed() || !TrustedProjects.isProjectTrusted(project)) return;
                try { report = MetadataInspector.inspect(Path.of(root), indicator::checkCanceled); }
                catch (InvalidPathException e) { report = "Keel: unsupported local project path."; }
            }
            @Override public void onSuccess() {
                if (report != null && !project.isDisposed() && TrustedProjects.isProjectTrusted(project))
                    Messages.showInfoMessage(project, report, "Keel Local Metadata");
            }
        }.queue();
    }
}
